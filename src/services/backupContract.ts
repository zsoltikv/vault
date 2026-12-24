import { consoles, gameStatuses } from "./consoleArchive";
import schema from "./backupSchema.json";

const backupMaxBytes = 8 * 1024 * 1024;
type Value =
  string | number | boolean | null | Value[] | { [key: string]: Value };
export type BackupDocument = { [key: string]: Value };
type Row = Record<string, Value>;

interface Rule {
  type?: string;
  nullable?: boolean;
  format?: string;
  pattern?: string;
  min?: number;
  max?: number;
  values?: unknown[];
  items?: Rule;
  properties?: Record<string, Rule>;
}

const keys = {
  entries: [
    "kind",
    "collection_context",
    "primary_provider",
    "primary_external_id",
  ],
  identifiers: ["kind", "collection_context", "provider", "external_id"],
  seasons: ["entry_id", "season_number"],
  tmdb: ["entry_id"],
  tmdb_seasons: ["entry_id", "season_number"],
  igdb: ["igdb_id"],
  ownership: ["platform", "platform_game_id"],
  steam_statuses: ["app_id"],
  console_platforms: ["entry_id", "platform"],
} as const;

export type BackupBucket = keyof typeof keys;
export type RestorePreview = {
  counts: Record<Exclude<BackupBucket, "console_platforms">, BucketCounts> & {
    console_platforms?: BucketCounts;
  };
  blocked: number;
  missingSteamAppIds: number[];
  revision: string;
};

type BucketCounts = {
  add: number;
  match: number;
  keep: number;
  update: number;
};

function shape(value: unknown, rule: Rule, location: string): void {
  if (value === null && rule.nullable) return;
  if (
    (!rule.type || rule.type === "object") &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    const expected = Object.entries(rule.properties ?? rule);
    if (
      expected.length === Object.keys(value).length &&
      expected.every(([key]) => Object.hasOwn(value, key))
    ) {
      for (const [key, next] of expected)
        shape((value as Row)[key], next, location + "." + key);
      return;
    }
  } else if (
    rule.type === "array" &&
    Array.isArray(value) &&
    value.length <= rule.max!
  ) {
    value.forEach((item, index) =>
      shape(item, rule.items!, `${location}[${index + 1}]`),
    );
    return;
  } else if (rule.type === "enum" && rule.values?.includes(value)) {
    return;
  } else if (rule.type === "boolean" && typeof value === "boolean") {
    return;
  } else if (
    rule.type === "number" &&
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= rule.min! &&
    value <= rule.max!
  ) {
    return;
  } else if (
    rule.type === "string" &&
    typeof value === "string" &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value) &&
    [...value].length <= rule.max! &&
    (!rule.pattern ||
      new RegExp(rule.pattern.replace("[^[:space:]]", "\\S")).test(value))
  ) {
    if (!rule.format) return;
    const day = value.slice(0, 10);
    const date = new Date(day);
    if (
      !day.startsWith("0000-") &&
      !Number.isNaN(date.valueOf()) &&
      date.toISOString().slice(0, 10) === day &&
      Number.isFinite(Date.parse(value)) &&
      !/[+-](?:1[6-9]|2[0-3]):\d{2}$/.test(value)
    )
      return;
  }
  throw new Error(`Invalid backup field: ${location}.`);
}

const identity = (item: Row, fields: readonly string[]) =>
  JSON.stringify(fields.map((field) => item[field]));

// Date.parse discards the last three fractional digits that PostgreSQL keeps.
function timestampMicros(value: string) {
  const fraction = /\.(\d{1,6})/.exec(value)?.[1] ?? "";
  return (
    BigInt(Date.parse(value)) * 1000n + BigInt(fraction.padEnd(6, "0").slice(3))
  );
}

const releaseId = { type: "number", min: 1, max: Number.MAX_SAFE_INTEGER };
const releaseRule: Rule = {
  type: "object",
  nullable: true,
  properties: {
    sourceId: releaseId,
    platformId: { ...releaseId, nullable: true },
    regionId: { ...releaseId, nullable: true },
    precision: {
      type: "enum",
      values: ["year", "quarter", "month", "day", "tbd"],
    },
    value: { type: "string", max: 10, nullable: true },
  },
};

function validateRelease(metadata: Row) {
  if (metadata.release === null) return;
  const { precision, value } = metadata.release as Row;
  if (precision === "tbd" && value === null && metadata.releasedAt === null)
    return;
  if (typeof value === "string" && !value.startsWith("0000")) {
    if (precision === "day" && value === metadata.releasedAt) return;
    if (
      metadata.releasedAt === null &&
      ((precision === "year" && /^[0-9]{4}$/.test(value)) ||
        (precision === "quarter" && /^[0-9]{4}-Q[1-4]$/.test(value)) ||
        (precision === "month" && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value)))
    )
      return;
  }
  throw new Error("Invalid IGDB release precision.");
}

export function validateBackup(input: unknown): BackupDocument {
  const version =
    input !== null && typeof input === "object" && "version" in input
      ? input.version
      : undefined;
  const contract =
    version === 2 || version === 3
      ? {
          ...schema,
          version: { type: "enum", values: [version] },
          console_platforms: {
            type: "array",
            max: 20000,
            items: {
              entry_id: schema.entries.items.id,
              platform: { type: "enum", values: consoles.map(({ id }) => id) },
              status: { type: "enum", values: gameStatuses },
            },
          },
        }
      : schema;
  const v3Contract = {
    ...contract,
    igdb: {
      ...schema.igdb,
      items: {
        ...schema.igdb.items,
        metadata: { ...schema.igdb.items.metadata, release: releaseRule },
      },
    },
  };
  shape(
    input,
    (version === 3 ? v3Contract : contract) as unknown as Rule,
    "backup",
  );
  const document = input as BackupDocument;
  const rows = document as Record<BackupBucket, Row[]>;
  if (version === 3) {
    for (const { metadata } of rows.igdb) validateRelease(metadata as Row);
  }
  for (const bucket of Object.keys(keys) as BackupBucket[]) {
    const records = rows[bucket] ?? [];
    const identities = new Set(
      records.map((item) => identity(item, keys[bucket])),
    );
    if (identities.size !== records.length)
      throw new Error(`Duplicate identity in ${bucket}.`);
  }
  const entries = new Map(rows.entries.map((item) => [item.id, item]));
  if (entries.size !== rows.entries.length)
    throw new Error("Duplicate entry ID.");
  const aliases = new Set(
    rows.identifiers.map((item) =>
      identity(item, ["entry_id", ...keys.identifiers]),
    ),
  );
  const tmdb = new Map(rows.tmdb.map((item) => [item.entry_id, item]));
  const igdbIds = new Set(
    rows.identifiers
      .filter((item) => item.provider === "igdb")
      .map((item) => item.external_id),
  );
  const status = {
    movie: ["Watchlist", "Watched"],
    tv: ["Watchlist", "Watching", "Completed"],
    game: ["Wishlist", "Backlog", "Playing", "Completed"],
  };
  if (
    rows.entries.some(
      (item) =>
        !status[item.kind as keyof typeof status].includes(
          item.status as string,
        ) ||
        (item.kind !== "game" && item.collection_context !== "manual") ||
        !aliases.has(
          JSON.stringify([
            item.id,
            item.kind,
            item.collection_context,
            item.primary_provider,
            item.primary_external_id,
          ]),
        ),
    ) ||
    rows.identifiers.some((item) => {
      const entry = entries.get(item.entry_id);
      const id = item.external_id as string;
      return (
        entry?.kind !== item.kind ||
        entry?.collection_context !== item.collection_context ||
        ["xbox", "xbl", "playstation", "psn"].includes(
          item.provider as string,
        ) ||
        (item.provider === "steam" &&
          (item.kind !== "game" ||
            item.collection_context !== "steam" ||
            !/^[1-9][0-9]{0,9}$/.test(id) ||
            Number(id) > 4294967295)) ||
        (item.provider === "igdb" &&
          (item.kind !== "game" || !/^[1-9][0-9]{0,14}$/.test(id))) ||
        (item.provider === "tmdb" &&
          (item.kind === "game" || !/^[1-9][0-9]{0,8}$/.test(id)))
      );
    }) ||
    rows.console_platforms?.some((item) => {
      const entry = entries.get(item.entry_id);
      return entry?.kind !== "game" || entry.collection_context !== "manual";
    }) ||
    rows.seasons.some((item) => entries.get(item.entry_id)?.kind !== "tv") ||
    rows.tmdb.some(
      (item) =>
        !aliases.has(
          JSON.stringify([
            item.entry_id,
            item.kind,
            "manual",
            "tmdb",
            item.external_id,
          ]),
        ),
    ) ||
    rows.tmdb_seasons.some((item) => tmdb.get(item.entry_id)?.kind !== "tv") ||
    rows.igdb.some(
      (item) =>
        (item.metadata as Row).id !== item.igdb_id ||
        !igdbIds.has(String(item.igdb_id)),
    ) ||
    rows.ownership.some(
      (item) =>
        !aliases.has(
          JSON.stringify([
            item.entry_id,
            "game",
            "steam",
            "steam",
            item.platform_game_id,
          ]),
        ) ||
        timestampMicros(item.last_synced_at as string) <
          timestampMicros(item.first_imported_at as string),
    )
  )
    throw new Error(
      "Invalid backup status, collection context or relationship.",
    );
  return document;
}

export async function readBackup(file: File) {
  if (!file.size || file.size > backupMaxBytes)
    throw new Error("Choose a JSON backup no larger than 8 MiB.");
  let data: unknown;
  try {
    data = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
    );
  } catch {
    throw new Error("The file is not valid UTF-8 JSON.");
  }
  return validateBackup(data);
}
