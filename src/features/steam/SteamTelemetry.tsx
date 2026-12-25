import { formatAchievementPercent } from "../archive/archiveFormat";
import { Medal, Check, Minus, LockKeyhole, CircleHelp } from "lucide-react";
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
        <div className="steam-completion">
          <svg
            className="record-cup"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            shapeRendering="crispEdges"
          >
            <path
              fillRule="evenodd"
              d="M5 2h14v2h4v6h-2v2h-4v2h-2v2h-2v3h4v2h2v2H5v-2h2v-2h4v-3H9v-2H7v-2H3v-2H1V4h4ZM3 6v3h2V6Zm16 0v3h2V6ZM8 4h2v5H8Z"
            />
          </svg>
          <div className="completion-readout">
            <span>
              {currentCompletion
                ? "Achievement progress"
                : "Last verified achievement progress"}
              :{" "}
            </span>
            <strong>
              {summary.unlocked_count} / {summary.achievement_total}{" "}
              <span className="completion-percent">
                <span className="sr-only">(</span>
                {formatAchievementPercent(
                  summary.completion_percent,
                  summary.unlocked_count,
                  summary.achievement_total,
                )}
                <span className="sr-only">)</span>
              </span>
            </strong>
            <progress
              aria-label={
                currentCompletion
                  ? "Achievement progress"
                  : "Last verified achievement progress"
              }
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
          </div>
        </div>
      ) : (
        <p>
          {availability?.schema === "empty" && summary?.achievement_total === 0
            ? "No achievements reported."
            : "Achievement completion unavailable."}
        </p>
      )}
      <dl className="record-signals steam-facts">
        {(
          [
            ["schema", "Definitions"],
            ["progress", "Personal progress"],
            ["rarity", "Global rarity"],
          ] as const
        ).map(([field, label]) => {
          const state = availability?.[field] ?? "unknown";
          const Icon = state === "complete" ? Check : Minus;
          return (
            <div key={field} data-state={state}>
              <dt>{label}</dt>
              <dd>
                <Icon aria-hidden="true" size={16} />
                {availabilityLabels[state]}
              </dd>
            </div>
          );
        })}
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
                <span className="record-badge" aria-hidden="true">
                  {row === undefined ? (
                    <CircleHelp />
                  ) : row.unlocked ? (
                    <Medal />
                  ) : (
                    <LockKeyhole />
                  )}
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
                </span>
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
                  <p className="record-rarity">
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
