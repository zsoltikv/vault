import { ArrowLeft } from "lucide-react";
import { DetailArtwork } from "./DetailArtwork";
import { useGameDetails } from "./igdbCatalog";
import type { ArtworkOrigin } from "./SharedArtwork";

export function IgdbDetailView({
  id,
  initialTitle,
  openingArtwork,
  onBack,
}: {
  id: number;
  initialTitle: string;
  openingArtwork: ArtworkOrigin | null;
  onBack: () => void;
}) {
  const outcome = useGameDetails(id);

  return (
    <div className="tmdb-detail igdb-detail">
      <button type="button" className="tmdb-back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to results
      </button>

      {!outcome && (
        <div className="tmdb-detail-loading">
          <div
            className="tmdb-detail-skeleton-poster skeleton"
            aria-hidden="true"
          />
          <p className="quiet" role="status">
            Loading IGDB details for {initialTitle}…
          </p>
        </div>
      )}
      {outcome?.kind === "unavailable" && (
        <p className="quiet" role="status">
          {outcome.message}
        </p>
      )}
      {outcome?.kind === "error" && (
        <p className="tmdb-state error" role="alert">
          {outcome.message}
        </p>
      )}
      {outcome?.kind === "ready" && (
        <DetailArtwork
          kind="game"
          title={outcome.details.title}
          poster={outcome.details.cover}
          backdrop={outcome.details.artwork}
          openingArtwork={openingArtwork}
        >
          {outcome.details.title !== initialTitle && (
            <h3 className="tmdb-detail-title">{outcome.details.title}</h3>
          )}
          {outcome.details.releasedAt && (
            <p className="tmdb-facts">
              <time dateTime={outcome.details.releasedAt}>
                {outcome.details.releasedAt}
              </time>
            </p>
          )}
          {outcome.details.genres.length > 0 && (
            <ul className="tmdb-genres" aria-label="Genres">
              {outcome.details.genres.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
          {outcome.details.platforms.length > 0 && (
            <div className="igdb-platforms">
              <h4>Platforms</h4>
              <ul className="tmdb-genres" aria-label="Platforms">
                {outcome.details.platforms.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="tmdb-overview">
            {outcome.details.overview ?? "No overview available."}
          </p>
        </DetailArtwork>
      )}
    </div>
  );
}
