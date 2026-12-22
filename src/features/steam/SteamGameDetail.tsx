import { formatDuration, formatLastPlayed } from "../archive/archiveFormat";
import { useEffect, useState, type ReactNode } from "react";
import { loadSteamTelemetry } from "../../services/steam";
import type { GameDetails } from "../../services/igdb";
import type { SteamLibraryRow } from "../../services/steamRows";
import { GameArtwork } from "../archive/IgdbDetailView";
import { SteamTelemetry, type Telemetry } from "./SteamTelemetry";

export function SteamPlaytime({ game }: { game: SteamLibraryRow }) {
  const lastPlayed = formatLastPlayed(game.last_played_at);
  const platforms = [
    ["Windows", game.windows_minutes],
    ["Linux", game.linux_minutes],
    ["macOS", game.macos_minutes],
    ["Steam Deck", game.deck_minutes],
  ] as const;
  return (
    <section
      className="steam-detail-section activity-record"
      aria-label="Playtime"
    >
      <h3>Playtime</h3>
      <dl className="activity-summary">
        <div data-missing={game.total_minutes === null}>
          <dt>Total</dt>
          <dd>{formatDuration(game.total_minutes)}</dd>
        </div>
        <div data-missing={game.recent_minutes === null}>
          <dt>Last two weeks</dt>
          <dd>{formatDuration(game.recent_minutes)}</dd>
        </div>
        <div data-missing={!lastPlayed}>
          <dt>Last played</dt>
          <dd>
            {lastPlayed && game.last_played_at ? (
              <time dateTime={game.last_played_at}>{lastPlayed}</time>
            ) : (
              "Unavailable"
            )}
          </dd>
        </div>
      </dl>
      <dl className="platform-times">
        {platforms.map(([label, minutes]) => (
          <div key={label} data-missing={minutes === null}>
            <dt>{label}</dt>
            <dd>{formatDuration(minutes)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function SteamGameDetail({
  game,
  title,
  details,
  children,
}: {
  game: SteamLibraryRow;
  title: string;
  details: GameDetails | undefined;
  children: ReactNode;
}) {
  const [telemetry, setTelemetry] = useState<Telemetry | "error" | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadSteamTelemetry(game.app_id, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setTelemetry(data);
      },
      () => {
        if (!controller.signal.aborted) setTelemetry("error");
      },
    );
    return () => controller.abort();
  }, [game.app_id, attempt]);
  return (
    <div className="tmdb-detail igdb-detail steam-detail">
      <div className="steam-identity-plate">
        <GameArtwork
          details={details}
          initialTitle={title}
          openingArtwork={null}
          fallbackUrl={game.icon_url}
        >
          <div className="record-controls">
            <span className="record-platform">Steam</span>
            {children}
          </div>
        </GameArtwork>
      </div>
      <SteamPlaytime game={game} />
      {telemetry === null ? (
        <p role="status">Loading Steam achievements…</p>
      ) : telemetry === "error" ? (
        <>
          <p role="alert">Could not load Steam achievements.</p>
          <button
            onClick={() => {
              setTelemetry(null);
              retry(attempt + 1);
            }}
          >
            Try again
          </button>
        </>
      ) : (
        <SteamTelemetry data={telemetry} />
      )}
    </div>
  );
}
