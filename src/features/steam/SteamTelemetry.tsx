import { formatAchievementPercent } from "../archive/archiveFormat";
import { Medal } from "lucide-react";
import type { loadSteamTelemetry } from "../../services/steam";
import { isCurrentAchievementSnapshot } from "../../services/steamRows";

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
  empty: "None reported",
  unknown: "Unknown",
  unsupported: "Unavailable (not supported)",
  incomplete: "Incomplete",
  failed: "Last sync failed",
};

export function SteamTelemetry({ data }: { data: Telemetry }) {
  const { summary, definitions, progress } = data;
  const availability = summary?.availability;
  const active = definitions.filter(
    (row) =>
      summary?.definitions_at == null ||
      row.definition_observed_at === summary.definitions_at,
  );
  const byKey = new Map(progress.map((row) => [row.achievement_key, row]));
  const currentCompletion = summary && isCurrentAchievementSnapshot(summary);
  return (
    <section className="steam-detail-section" aria-label="Achievements">
      <h3>Achievements</h3>
      {summary &&
      summary.completion_percent !== null &&
      summary.unlocked_count !== null &&
      summary.achievement_total !== null &&
      summary.achievement_total > 0 ? (
        <p className="steam-completion">
          {currentCompletion
            ? "Achievement progress"
            : "Last verified achievement progress"}
          :{" "}
          <strong>
            {summary.unlocked_count} / {summary.achievement_total} (
            {formatAchievementPercent(
              summary.completion_percent,
              summary.unlocked_count,
              summary.achievement_total,
            )}
            )
          </strong>
          <progress
            aria-hidden="true"
            className="trace-progress"
            value={summary.unlocked_count}
            max={summary.achievement_total}
          />
          {summary.perfect_game === true && (
            <span className="steam-completion-mark">
              <Medal size={18} aria-hidden="true" />
              {currentCompletion
                ? "Verified Perfect Game"
                : "Previously verified Perfect Game"}
            </span>
          )}
        </p>
      ) : (
        <p>
          {availability?.schema === "empty" && summary?.achievement_total === 0
            ? "No achievements reported."
            : "Achievement completion unavailable."}
        </p>
      )}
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
              <li
                key={definition.achievement_key}
                className={
                  row?.unlocked === true ? "achievement-unlocked" : undefined
                }
              >
                {icon && (
                  <img
                    src={icon}
                    width="48"
                    height="48"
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
                  <p className="achievement-state">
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
