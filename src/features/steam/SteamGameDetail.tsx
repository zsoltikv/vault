import { formatDuration, formatLastPlayed } from "../archive/archiveFormat";
import { useEffect, useState, type ReactNode } from "react";
import { loadSteamTelemetry } from "../../services/steam";
import type { GameDetails } from "../../services/igdb";
import type { SteamLibraryRow } from "../../services/steamRows";
import { GameArtwork } from "../archive/IgdbDetailView";
import { SteamTelemetry, type Telemetry } from "./SteamTelemetry";

export function SteamPlaytime({ game }: { game: SteamLibraryRow }) {
  const lastPlayed = formatLastPlayed(game.last_played_at);
  const times = [
    ["Total", game.total_minutes],
    ["Last two weeks", game.recent_minutes],
    ["Windows", game.windows_minutes],
    ["Linux", game.linux_minutes],
    ["macOS", game.macos_minutes],
    ["Steam Deck", game.deck_minutes],
  ] as const;
  return (
    <section className="steam-detail-section" aria-label="Playtime">
      <h3>Playtime</h3>
      <dl className="steam-facts activity-summary">
        {times.map(([label, minutes]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatDuration(minutes)}</dd>
          </div>
        ))}
        <div>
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
      <GameArtwork
        details={details}
        initialTitle={title}
        openingArtwork={null}
        fallbackUrl={game.icon_url}
      >
        {children}
      </GameArtwork>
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
