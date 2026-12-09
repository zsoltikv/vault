export const exactDecimal = Symbol("Steam statistic decimal");
export class SteamDataUnavailable extends Error {}
export class SteamAchievementsUnsupported extends SteamDataUnavailable {}

function achievementsUnsupported(stats: Record<string, unknown>) {
  return (
    stats.success === false && stats.error === "Requested app has no stats"
  );
}

function invalid(): never {
  throw new Error("Invalid Steam response");
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}

function rows<T>(
  value: unknown,
  key: (row: T) => string | number,
  read: (row: Record<string, unknown>) => T,
) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length > 20000) return invalid();
  const seen = new Set<string | number>();
  return value.map((raw: unknown) => {
    const row = read(object(raw));
    const id = key(row);
    if (seen.has(id)) return invalid();
    seen.add(id);
    return row;
  });
}

function text(value: unknown, maxLength = 4096) {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > maxLength) return invalid();
  return value.trim() || null;
}

function integer(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (value == null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > max
  )
    return invalid();
  return value;
}

function key(value: unknown) {
  return text(value, 255) ?? invalid();
}

function achievementKey(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 255 ||
    !value.trim() ||
    value.includes("\u0000") ||
    /[\uD800-\uDFFF]/u.test(value)
  )
    return invalid();
  return value;
}

function checkApp(row: Record<string, unknown>, appId?: number) {
  if (appId !== undefined && row.appid !== undefined && row.appid !== appId)
    return invalid();
}

function achievementEnvelope(value: unknown, field: string) {
  const root = object(value);
  return Object.keys(root).length ? object(root[field]) : {};
}

const imageHosts = new Set([
  "avatars.steamstatic.com",
  "avatars.akamai.steamstatic.com",
  "avatars.cloudflare.steamstatic.com",
  "avatars.fastly.steamstatic.com",
  "cdn.akamai.steamstatic.com",
  "cdn.cloudflare.steamstatic.com",
  "shared.akamai.steamstatic.com",
  "shared.fastly.steamstatic.com",
  "steamcdn-a.akamaihd.net",
  "steamcommunity-a.akamaihd.net",
]);

function image(value: unknown) {
  const raw = text(value, 512);
  if (!raw) return null;
  const url = URL.parse(raw);
  if (
    !url ||
    url.protocol !== "https:" ||
    !imageHosts.has(url.host) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(?:[a-z0-9_-]+\/)*[a-f0-9]{32,64}(?:_full|_medium)?\.(?:jpg|jpeg|png)$/i.test(
      url.pathname,
    )
  )
    return null;
  return url.origin + url.pathname;
}

function game(row: Record<string, unknown>) {
  const appId = integer(row.appid, 4294967295) || invalid();
  const hash = text(row.img_icon_url, 128);
  return {
    appId,
    title: text(row.name),
    iconUrl:
      hash && /^[a-f0-9]{40}$/i.test(hash)
        ? `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/${appId}/${hash}.jpg`
        : null,
    totalMinutes: integer(row.playtime_forever, 2147483647),
    recentMinutes: integer(row.playtime_2weeks, 2147483647),
    windowsMinutes: integer(row.playtime_windows_forever, 2147483647),
    linuxMinutes: integer(row.playtime_linux_forever, 2147483647),
    macosMinutes: integer(row.playtime_mac_forever, 2147483647),
    deckMinutes: integer(row.playtime_deck_forever, 2147483647),
    lastPlayedUnixSeconds: integer(row.rtime_last_played),
  };
}

function gameList(value: unknown, countField: string) {
  const root = object(object(value).response);
  const count = integer(root[countField]);
  const games = rows(root.games, (row) => row.appId, game);
  if (count === null && games === null) throw new SteamDataUnavailable();
  if (count !== null && (games?.length ?? 0) !== count) return invalid();
  return { count, games: games ?? [] };
}

function playerStats(value: unknown, steamId64: string) {
  const stats = object(object(value).playerstats);
  if (stats.success === false) throw new SteamDataUnavailable();
  if (stats.success !== undefined && stats.success !== true) return invalid();
  if (stats.steamID !== undefined && stats.steamID !== steamId64)
    return invalid();
  if (stats.success !== true && stats.steamID !== steamId64) return invalid();
  return stats;
}

function progress(row: Record<string, unknown>) {
  if (row.achieved !== 0 && row.achieved !== 1) return invalid();
  const unlockTime = integer(row.unlocktime, 253402300799);
  if (row.achieved === 0 && unlockTime) return invalid();
  return {
    key: achievementKey(row.apiname),
    unlocked: row.achieved === 1,
    unlockedAtUnixSeconds: unlockTime || null, // Steam uses 0 for no unlock timestamp.
  };
}

function definition(row: Record<string, unknown>) {
  if (row.hidden != null && row.hidden !== 0 && row.hidden !== 1)
    return invalid();
  const name = text(row.displayName);
  const description = text(row.description);
  if (name?.includes("\u0000") || description?.includes("\u0000"))
    return invalid();
  return {
    key: achievementKey(row.name),
    name,
    description,
    iconUrl: image(row.icon),
    lockedIconUrl: image(row.icongray),
    hidden: row.hidden == null ? null : row.hidden === 1,
  };
}

function rarity(row: Record<string, unknown>) {
  const raw = row.percent;
  const percent =
    typeof raw === "string" && /^\d{1,3}(?:\.\d+)?$/.test(raw)
      ? Number(raw)
      : raw;
  if (
    percent != null &&
    (typeof percent !== "number" ||
      !Number.isFinite(percent) ||
      percent < 0 ||
      percent > 100)
  )
    return invalid();
  return { key: achievementKey(row.name), percent: percent ?? null };
}

function stat(row: Record<string, unknown>) {
  if (
    row.value != null &&
    (typeof row.value !== "number" || !Number.isFinite(row.value))
  )
    return invalid();
  return { key: key(row.name), value: row.value ?? null };
}

function statLabel(raw: unknown) {
  const value = text(raw);
  if (value?.includes("\u0000") || (value && /[\uD800-\uDFFF]/u.test(value)))
    return invalid();
  return value;
}

export const steamReaders = {
  profile(value: unknown, steamId64: string) {
    const players = object(object(value).response).players;
    if (!Array.isArray(players) || players.length > 1) return invalid();
    if (players.length === 0) throw new SteamDataUnavailable();
    const row = object(players[0]);
    if (row.steamid !== steamId64) return invalid();
    return {
      displayName: statLabel(row.personaname),
      avatarUrl: image(row.avatarfull ?? row.avatarmedium ?? row.avatar),
    };
  },
  library: (value: unknown) => gameList(value, "game_count"),
  recent: (value: unknown) => gameList(value, "total_count"),
  achievements(value: unknown, steamId64: string, appId?: number) {
    const root = achievementEnvelope(value, "playerstats");
    checkApp(root, appId);
    if (root.steamID !== undefined && root.steamID !== steamId64)
      return invalid();
    if (achievementsUnsupported(root)) throw new SteamAchievementsUnsupported();
    if (!Object.keys(root).length) return { achievements: null };
    const stats = playerStats(value, steamId64);
    return {
      achievements: rows(stats.achievements, (row) => row.key, progress),
    };
  },
  schema(value: unknown, _steamId64?: string, appId?: number) {
    const game = achievementEnvelope(value, "game");
    checkApp(game, appId);
    const schema =
      game.availableGameStats == null ? {} : object(game.availableGameStats);
    return {
      title: text(game.gameName),
      achievements: rows(schema.achievements, (row) => row.key, definition),
      stats: rows(
        schema.stats,
        (row: { key: string }) => row.key,
        (row) => ({
          key: key(row.name),
          name: text(row.displayName),
        }),
      ),
    };
  },
  rarity(value: unknown, _steamId64?: string, appId?: number) {
    const root = achievementEnvelope(value, "achievementpercentages");
    checkApp(root, appId);
    return { achievements: rows(root.achievements, (row) => row.key, rarity) };
  },
  statDefinitions(value: unknown, _steamId64: string, appId?: number) {
    const game = achievementEnvelope(value, "game");
    checkApp(game, appId);
    const schema =
      game.availableGameStats == null ? {} : object(game.availableGameStats);
    return {
      stats: rows(
        schema.stats,
        (row: { key: string }) => row.key,
        (row) => ({
          key: achievementKey(row.name),
          name: statLabel(row.displayName),
          description: statLabel(row.description),
        }),
      ),
    };
  },
  statValues(value: unknown, steamId64: string, appId?: number) {
    const root = achievementEnvelope(value, "playerstats");
    checkApp(root, appId);
    if (root.steamID !== undefined && root.steamID !== steamId64)
      return invalid();
    if (achievementsUnsupported(root)) throw new SteamAchievementsUnsupported();
    if (!Object.keys(root).length) return { stats: null };
    return {
      stats: rows(
        playerStats(value, steamId64).stats,
        (row: { key: string }) => row.key,
        (row) => {
          const decimal =
            row.value == null
              ? null
              : (object(row.value) as Record<symbol, unknown>)[exactDecimal];
          // Bound the decimal and exponent well within PostgreSQL numeric's range.
          if (
            decimal !== null &&
            (typeof decimal !== "string" ||
              !/^-?\d{1,128}(?:\.\d{1,128})?(?:[eE][+-]?\d{1,3})?$/.test(
                decimal,
              ))
          )
            return invalid();
          return { key: achievementKey(row.name), value: decimal };
        },
      ),
    };
  },
  stats(value: unknown, steamId64: string) {
    const stats = playerStats(value, steamId64);
    return { stats: rows(stats.stats, (row) => row.key, stat) };
  },
};
