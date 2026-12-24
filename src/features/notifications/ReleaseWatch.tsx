import { useEffect, useState } from "react";
import { releaseWatch, type Watch } from "../../services/releaseWatch";

const platforms: Record<number, string> = {
  6: "Steam · Windows",
  48: "PS4",
  167: "PS5",
  49: "Xbox One",
  169: "Xbox Series X|S",
};
const reasons: Record<string, string> = {
  identity: "No unique catalog match.",
  edition: "Edition not confirmed.",
  incomplete: "Release details are incomplete.",
  conflict: "Date or region could not be confirmed.",
  store: "Steam Store date not confirmed for Hungary.",
  limited: "Provider rate limit reached.",
  provider: "Provider unavailable.",
  interrupted: "Last check interrupted.",
  pending: "Waiting for the first check.",
};
export function ReleaseWatch({ target }: { target: string }) {
  const [watch, setWatch] = useState<Watch>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    releaseWatch(target).then(
      (data) => {
        if (current) setWatch(data);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [target]);
  async function update(platform: number) {
    setBusy(true);
    try {
      setWatch(await releaseWatch(target, platform));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="release-watch">
      <summary>
        Release alerts ·{" "}
        {failed
          ? "Unavailable"
          : !watch
            ? "Checking…"
            : !watch.enabled
              ? "Off"
              : watch.reason === "verified"
                ? "Watching"
                : "Pending"}
      </summary>
      {failed && (
        <p role="alert">
          Could not confirm alert settings. Reopen this game to check.
        </p>
      )}
      {watch && (
        <>
          <label>
            Watch for date changes
            <select
              disabled={busy}
              value={watch.enabled ? (watch.platform ?? 0) : 0}
              onChange={(event) => void update(Number(event.target.value))}
            >
              <option value={0}>Off</option>
              {[
                ...new Set([
                  ...watch.choices,
                  ...(watch.enabled && watch.platform ? [watch.platform] : []),
                ]),
              ].map((id) => (
                <option
                  key={id}
                  value={id}
                  disabled={!watch.choices.includes(id)}
                >
                  {platforms[id]}
                </option>
              ))}
            </select>
          </label>
          <p>
            Europe · Exact dates only. Alerts show the game title and both dates
            on subscribed devices.
          </p>
          <div role="status">
            {watch.enabled && (
              <p>
                {watch.date
                  ? "Last verified: " +
                    watch.date +
                    (watch.region === "worldwide"
                      ? " · Worldwide"
                      : " · Europe")
                  : "No verified date"}{" "}
                ·{" "}
                {watch.checked
                  ? "Checked " + new Date(watch.checked).toLocaleString()
                  : "Not checked yet"}
              </p>
            )}
            {watch.reason && watch.reason !== "verified" && (
              <p>
                Alerts paused.{" "}
                {reasons[watch.reason] ?? "Verification pending."}
              </p>
            )}
            {watch.enabled && (
              <p>
                {watch.devices
                  ? "Subscribed devices: " + watch.devices
                  : "Enable notifications in Settings to receive alerts."}
              </p>
            )}
          </div>
        </>
      )}
    </details>
  );
}
