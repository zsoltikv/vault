import { useRef, useState, type ReactNode } from "react";
import { gameImageUrl } from "../../services/igdb";
import { imageUrl, type Kind } from "../../services/tmdb";
import { PosterFrame } from "./PosterFrame";
import { SharedArtwork, type ArtworkOrigin } from "./SharedArtwork";

export function DetailArtwork({
  kind,
  title,
  poster,
  backdrop,
  fallbackUrl = null,
  openingArtwork,
  children,
}: {
  kind: Kind | "game";
  title: string;
  poster: string | null;
  backdrop: string | null;
  fallbackUrl?: string | null;
  openingArtwork: ArtworkOrigin | null;
  children: ReactNode;
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const [failedBackdrop, setFailedBackdrop] = useState<string | null>(null);
  const candidate =
    kind === "game"
      ? gameImageUrl(backdrop, "720p")
      : imageUrl(backdrop, "w780");
  const backdropUrl = candidate !== failedBackdrop ? candidate : null;

  return (
    <>
      {backdropUrl && (
        <div ref={backdropRef} className="tmdb-backdrop" aria-hidden="true">
          <img
            src={backdropUrl}
            alt=""
            onError={() => setFailedBackdrop(backdropUrl)}
          />
        </div>
      )}
      <div className="tmdb-detail-layout">
        <div ref={posterRef} className="tmdb-detail-poster">
          <PosterFrame
            key={poster ?? ""}
            path={poster}
            title={title}
            kind={kind}
            fallbackUrl={fallbackUrl}
          />
        </div>
        <div className="tmdb-detail-meta">{children}</div>
      </div>
      {openingArtwork && (
        <SharedArtwork
          origin={openingArtwork}
          targetRef={
            openingArtwork.role === "poster" || !backdropUrl
              ? posterRef
              : backdropRef
          }
          targetUrl={
            openingArtwork.role === "poster"
              ? kind === "game"
                ? gameImageUrl(poster, "cover_big")
                : imageUrl(poster, "w500")
              : backdropUrl
          }
        />
      )}
    </>
  );
}
