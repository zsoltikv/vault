import type { loadSteamTelemetry } from "../../services/steam";

export function SteamTimestamp({ value }: { value: string | null }) {
  return value === null ? (
    "Unavailable"
  ) : (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      })}{" "}
      UTC
    </time>
  );
}

export type Telemetry = Awaited<ReturnType<typeof loadSteamTelemetry>>;

const availabilityLabels = {
  complete: "Available",
  successful: "Available",
  empty: "None reported",
  unknown: "Unknown",
  unsupported: "Unavailable (not supported)",
  incomplete: "Incomplete",
  failed: "Last sync failed",
};

function Achievements({ data }: { data: Telemetry }) {
  const { summary, definitions, progress } = data;
  const availability = summary?.availability;
  const active = definitions.filter(
    (row) =>
      summary?.definitions_at == null ||
      row.definition_observed_at === summary.definitions_at,
  );
  const byKey = new Map(progress.map((row) => [row.achievement_key, row]));
  const hasCompletion =
    summary?.completion_percent != null &&
    summary.unlocked_count !== null &&
    summary.achievement_total !== null &&
    summary.achievement_total > 0;
  const currentCompletion =
    availability?.schema === "complete" &&
    availability.progress === "complete" &&
    summary?.progress_at === summary?.attempted_at &&
    summary?.definitions_at === summary?.attempted_at;
  return (
    <section className="steam-detail-section" aria-label="Achievements">
      <h3>Achievements</h3>
      <dl className="steam-facts">
        <div>
          <dt>Definitions</dt>
          <dd>{availabilityLabels[availability?.schema ?? "unknown"]}</dd>
        </div>
        <div>
          <dt>Personal progress</dt>
          <dd>{availabilityLabels[availability?.progress ?? "unknown"]}</dd>
        </div>
        <div>
          <dt>Global rarity</dt>
          <dd>{availabilityLabels[availability?.rarity ?? "unknown"]}</dd>
        </div>
      </dl>
      {hasCompletion ? (
        <p>
          {currentCompletion
            ? "Achievement progress"
            : "Last verified achievement progress"}
          : {summary.unlocked_count} / {summary.achievement_total} (
          {summary.completion_percent}%)
          {summary.perfect_game === true &&
            (currentCompletion
              ? " · Verified Perfect Game"
              : " · Previously verified Perfect Game")}
        </p>
      ) : (
        <p>
          {availability?.schema === "empty" && summary?.achievement_total === 0
            ? "No achievements reported."
            : "Achievement completion unavailable."}
        </p>
      )}
      {active.length > 0 && (
        <ul className="steam-telemetry-list">
          {active.map((definition) => {
            const row = byKey.get(definition.achievement_key);
            const staleProgress =
              row && row.observed_at !== summary?.attempted_at;
            const icon =
              row?.unlocked === true
                ? definition.icon_url
                : row?.unlocked === false
                  ? definition.locked_icon_url
                  : null;
            return (
              <li key={definition.achievement_key}>
                {icon && (
                  <img
                    src={icon}
                    width="32"
                    height="32"
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                )}
                <div className="steam-achievement-copy">
                  <h4>{definition.name ?? definition.achievement_key}</h4>
                  {definition.description && <p>{definition.description}</p>}
                  <p>
                    {row === undefined
                      ? "Unlock state unknown"
                      : row.unlocked
                        ? "Unlocked"
                        : "Locked"}
                    {staleProgress && " · Last known"}
                  </p>
                  {row?.unlocked && (
                    <p>
                      Unlocked at: <SteamTimestamp value={row.unlocked_at} />
                    </p>
                  )}
                  <p>
                    Global rarity:{" "}
                    {definition.global_percent === null
                      ? "Unavailable"
                      : definition.global_percent +
                        "%" +
                        (definition.rarity_observed_at !== summary?.attempted_at
                          ? " · Last known"
                          : "")}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Statistics({ data }: { data: Telemetry }) {
  const { stats, statAvailability, statDefinitions } = data;
  const availability = statAvailability?.availability;
  const definitions = statDefinitions.filter(
    (row) =>
      availability?.definitions !== "successful" ||
      row.observed_at === statAvailability?.attempted_at,
  );
  const values = new Map(stats.map((row) => [row.stat_key, row]));
  const knownKeys = new Set(definitions.map((row) => row.stat_key));
  const entries = [
    ...definitions.map(({ stat_key, name, description }) => ({
      key: stat_key,
      name,
      description,
    })),
    ...stats
      .filter(
        (row) =>
          availability?.definitions !== "successful" &&
          !knownKeys.has(row.stat_key),
      )
      .map(({ stat_key }) => ({
        key: stat_key,
        name: null,
        description: null,
      })),
  ];
  return (
    <section className="steam-detail-section" aria-label="Personal statistics">
      <h3>Personal statistics</h3>
      <dl className="steam-facts">
        <div>
          <dt>Definitions</dt>
          <dd>{availabilityLabels[availability?.definitions ?? "unknown"]}</dd>
        </div>
        <div>
          <dt>Values</dt>
          <dd>{availabilityLabels[availability?.values ?? "unknown"]}</dd>
        </div>
      </dl>
      {entries.length === 0 ? (
        <p>
          {availability?.definitions === "successful" &&
          availability.values === "successful"
            ? "No personal statistics reported."
            : "No personal statistics available."}
        </p>
      ) : (
        <dl className="steam-telemetry-list">
          {entries.map(({ key, name, description }) => {
            const value = values.get(key);
            return (
              <div key={key}>
                <dt>{name ?? key}</dt>
                <dd>
                  {description && <p>{description}</p>}
                  <span>{value?.value ?? "Value unavailable"}</span>
                  {value &&
                    value.observed_at !== statAvailability?.attempted_at && (
                      <span> · Last known</span>
                    )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}

export function SteamTelemetry({ data }: { data: Telemetry }) {
  return (
    <>
      <Achievements data={data} />
      <Statistics data={data} />
    </>
  );
}
