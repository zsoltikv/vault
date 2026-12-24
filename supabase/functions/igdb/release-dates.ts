import type { GameRelease } from "./contracts.ts";

const pageSize = 500;
const maxPages = 3;

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

type Row = Record<string, unknown>;

// Use APICalypse keyset pagination. The order advances the cursor, never
// determines which release is earliest.
export async function fetchReleaseDates(
  gameId: number,
  references: unknown,
  query: (body: string, limit: number) => Promise<Row[]>,
  includeScope = false,
) {
  if (!positiveId(gameId)) throw new Error("Invalid game");
  if (!Array.isArray(references) || !references.every(positiveId))
    throw new Error("Invalid release date references");
  // Only an explicit empty relationship authorizes clearing a saved release.
  const expected = new Set<number>(references);
  if (!expected.size) return [];
  const seen = new Set<number>();
  const releases: Row[] = [];
  let cursor = 0;
  for (let page = 0; page < maxPages; page++) {
    const rows = await query(
      `fields id,game,date_format.format,date,y,m,d,platform,release_region${includeScope ? ".region,status.name" : ""}; where game = ${gameId} & id > ${cursor}; sort id asc; limit ${pageSize};`,
      pageSize,
    );
    let lastId = cursor;
    for (const row of rows) {
      if (
        !positiveId(row.id) ||
        row.id <= cursor ||
        row.game !== gameId ||
        !expected.has(row.id)
      )
        throw new Error("Invalid release date page");
      seen.add(row.id);
      lastId = Math.max(lastId, row.id);
      releases.push(row);
    }
    if (rows.length < pageSize) {
      if (seen.size !== expected.size)
        throw new Error("Missing release records");
      return releases;
    }
    cursor = lastId;
  }
  throw new Error("Release date page limit exceeded");
}

export function normalizeReleaseDate(row: Row): GameRelease | null {
  if (!positiveId(row.id)) return null;
  if (
    (row.platform !== undefined && !positiveId(row.platform)) ||
    (row.release_region !== undefined && !positiveId(row.release_region))
  )
    return null;
  const definition = row.date_format as Row | null | undefined;
  const format =
    typeof definition?.format === "string"
      ? definition.format.toUpperCase().replace(/[\s-]/g, "")
      : null;
  const context = {
    sourceId: row.id,
    platformId: positiveId(row.platform) ? row.platform : null,
    regionId: positiveId(row.release_region) ? row.release_region : null,
  };
  const seconds = row.date;
  const utc =
    typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    seconds >= -62135596800 &&
    seconds <= 253402300799
      ? new Date(seconds * 1000)
      : null;
  if (seconds !== undefined && !utc) return null;
  if (format === "TBD") return { precision: "tbd", value: null, ...context };
  // Missing components can come from UTC; explicit nulls are not evidence.
  if (row.y === null || row.m === null || row.d === null) return null;
  const year = row.y ?? utc?.getUTCFullYear();
  if (
    typeof year !== "number" ||
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999
  )
    return null;
  if (utc && year !== utc.getUTCFullYear()) return null;
  // Validate supplied components even for coarse formats, without turning
  // a provider's placeholder month/day into a more precise release.
  const utcMonth = utc ? utc.getUTCMonth() + 1 : undefined;
  const month = row.m ?? utcMonth;
  if (
    month !== undefined &&
    (typeof month !== "number" ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      (utcMonth !== undefined && month !== utcMonth))
  )
    return null;

  const day = row.d ?? utc?.getUTCDate();
  if (day !== undefined) {
    // Adding 400 preserves the Gregorian leap cycle for Date.UTC years 0–99.
    if (
      typeof month !== "number" ||
      typeof day !== "number" ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > new Date(Date.UTC(year + 400, month, 0)).getUTCDate() ||
      (utc && day !== utc.getUTCDate())
    )
      return null;
  }

  const yyyy = String(year).padStart(4, "0");
  if (format === "YYYY") return { precision: "year", value: yyyy, ...context };
  const quarter = format?.match(/^YYYYQ([1-4])$/)?.[1];
  if (quarter) {
    if (month !== undefined && Math.ceil(month / 3) !== Number(quarter))
      return null;
    return { precision: "quarter", value: `${yyyy}-Q${quarter}`, ...context };
  }
  if (month === undefined) return null;
  const yyyyMm = `${yyyy}-${String(month).padStart(2, "0")}`;
  if (format === "YYYYMMMM" || format === "YYYYMM")
    return { precision: "month", value: yyyyMm, ...context };
  if ((format !== "YYYYMMMMDD" && format !== "YYYYMMDD") || day === undefined)
    return null;
  const value = `${yyyyMm}-${String(day).padStart(2, "0")}`;
  return { precision: "day", value, ...context };
}

export function selectReleaseDate(rows: readonly Row[]): GameRelease | null {
  const byId = new Map<number, GameRelease>();
  for (const row of rows) {
    const release = normalizeReleaseDate(row);
    if (!release) throw new Error("Invalid release record");
    const existing = byId.get(release.sourceId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(release))
      throw new Error("Conflicting release records");
    byId.set(release.sourceId, release);
  }
  const precision = { day: 0, month: 1, quarter: 2, year: 3, tbd: 4 };
  const lowerBound = (release: GameRelease) => {
    const value = release.value ?? "~~~~";
    if (release.precision === "quarter") {
      const month = (Number(value.at(-1)) - 1) * 3 + 1;
      return `${value.slice(0, 4)}-${String(month).padStart(2, "0")}-01`;
    }
    return release.precision === "year"
      ? value + "-01-01"
      : release.precision === "month"
        ? value + "-01"
        : value;
  };
  return (
    [...byId.values()].sort(
      (a, b) =>
        Number(a.precision === "tbd") - Number(b.precision === "tbd") ||
        lowerBound(a).localeCompare(lowerBound(b)) ||
        precision[a.precision] - precision[b.precision] ||
        a.sourceId - b.sourceId,
    )[0] ?? null
  );
}
