import { Check, Lock, Plus } from "lucide-react";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { isPerfect, statuses } from "./archive";
import type { Entry } from "./archive";
import { Still } from "./Media";
import { Dialog } from "./Dialog";

const hours = (value: number | null) =>
  value === null ? "Unavailable" : `${value} h`;

function SteamTelemetry({ entry }: { entry: Entry }) {
  if (!entry.steam) return null;
  const { achievements, hours: total, recentHours, lastPlayed } = entry.steam;
  const unlocked = achievements?.filter((item) => item.unlocked).length;

  return (
    <section className="detail-section" aria-label="Steam telemetry">
      <div className="section-heading">
        <h3>Steam telemetry</h3>
        <span className="mono">Synthetic snapshot</span>
      </div>
      <dl className="telemetry">
        <div>
          <dt>Total playtime</dt>
          <dd>{hours(total)}</dd>
        </div>
        <div>
          <dt>Last two weeks</dt>
          <dd>{hours(recentHours)}</dd>
        </div>
        <div>
          <dt>Last played</dt>
          <dd>{lastPlayed ?? "Unavailable"}</dd>
        </div>
      </dl>
      <div className="section-heading">
        <h3>Achievements</h3>
        <span className={isPerfect(entry) ? "mono perfect-mark" : "mono"}>
          {achievements && isPerfect(entry) ? "Perfect game" : "Global rarity"}
        </span>
      </div>
      {achievements ? (
        <>
          <p className="achievement-total">
            {unlocked} of {achievements.length} unlocked
          </p>
          <progress
            aria-label="Achievement progress"
            max={achievements.length}
            value={unlocked}
          />
          <ul className="achievement-list">
            {achievements.map((item) => (
              <li key={item.name} data-unlocked={item.unlocked}>
                {item.unlocked ? <Check size={17} /> : <Lock size={16} />}
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.description}</small>
                </span>
                <span>
                  <strong>{item.rarity}%</strong>
                  <small>{item.unlocked ? "Unlocked" : "Locked"}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">Achievement and rarity data unavailable.</p>
      )}
    </section>
  );
}

export function Detail({
  entry,
  close,
  update,
}: {
  entry: Entry;
  close: () => void;
  update: (entry: Entry) => void;
}) {
  const [status, setStatus] = useState(entry.status);
  const statusField = useRef<HTMLSelectElement>(null);
  const [seasons, setSeasons] = useState(entry.seasons);
  const [feedback, setFeedback] = useState("");
  const dirty = status !== entry.status || seasons !== entry.seasons;
  const watched = seasons?.filter(Boolean).length ?? 0;
  const attribution =
    entry.group === "Steam Collection"
      ? "Steam"
      : entry.group === "My Collection"
        ? "IGDB"
        : "TMDB";

  function save(event: FormEvent) {
    event.preventDefault();
    update({ ...entry, status, saved: true, ...(seasons ? { seasons } : {}) });
    setFeedback(
      entry.saved
        ? "Changes saved for this session."
        : "Added to your demo archive.",
    );
  }

  return (
    <Dialog label={entry.title} close={close} variant="detail-dialog">
      <div
        className={`detail-header${entry.seasons ? " series-detail" : ""}${entry.steam ? " steam-detail" : ""}`}
      >
        <figure className="detail-art">
          <Still entry={entry} eager />
        </figure>
        <div className="detail-intro">
          <p className="eyebrow">{entry.group}</p>
          <h2>{entry.title}</h2>
          <p className="mono detail-meta">
            {entry.year} · {entry.genre}
            {entry.runtime ? ` · ${entry.runtime} min` : ""}
          </p>
          <p className="detail-description">{entry.description}</p>
          <form onSubmit={save} className="detail-form">
            <label className="field">
              <span>{entry.steam ? "Manual status" : "Collection status"}</span>
              <select
                ref={statusField}
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setFeedback("");
                }}
              >
                {statuses[entry.group].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            {seasons && (
              <fieldset className="season-field">
                <legend>
                  Season progress{" "}
                  <span className="mono">
                    {watched} / {seasons.length}
                  </span>
                </legend>
                <progress
                  max={seasons.length}
                  value={watched}
                  aria-label="Seasons watched"
                />
                {seasons.map((done, index) => (
                  <label key={index}>
                    <span>Season {index + 1}</span>
                    <span>
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={(event) => {
                          const value = event.target.checked;
                          setSeasons(
                            seasons.map((item, season) =>
                              season === index ? value : item,
                            ),
                          );
                          setFeedback("");
                        }}
                      />{" "}
                      Watched
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="detail-actions">
              <button
                type="submit"
                className="button primary"
                disabled={entry.saved && !dirty}
              >
                {entry.saved ? <Check size={17} /> : <Plus size={17} />}
                {entry.saved ? "Save changes" : "Add to archive"}
              </button>
              {dirty && entry.saved && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setStatus(entry.status);
                    setSeasons(entry.seasons);
                    setFeedback("Unsaved changes discarded.");
                    statusField.current?.focus();
                  }}
                >
                  Discard changes
                </button>
              )}
            </div>
            <p className="form-feedback" role="status">
              {feedback}
            </p>
          </form>
        </div>
      </div>
      <SteamTelemetry entry={entry} />
      <p className="attribution">
        {attribution} attribution placement · Original artwork and synthetic
        data; no {attribution} request.
      </p>
    </Dialog>
  );
}
