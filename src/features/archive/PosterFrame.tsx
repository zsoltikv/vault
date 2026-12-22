import { useState } from "react";
import { Film, Gamepad2, TvMinimal } from "lucide-react";
import { imageUrl, type Kind } from "../../services/tmdb";
import { isGameImageId } from "../../services/igdb";
import { GameArtworkImage } from "./GameArtworkImage";

type PosterFrameProps = {
  path: string | null;
  title: string;
  kind: Kind | "game";
  size?: "w185" | "w500" | "w780";
  className?: string;
  fallbackUrl?: string | null;
  landscapeFallback?: string | null;
  fallbackPosterPath?: string | null;
  backdrop?: boolean;
  gameProfile?: "thumbnail" | "poster";
  prioritizeGameArtwork?: boolean;
};

export function PosterFrame(props: PosterFrameProps) {
  const key = props.kind === "game" ? (props.path ?? "") : undefined;
  return <PosterFrameContent key={key} {...props} />;
}

function PosterFrameContent({
  path,
  title,
  kind,
  size = "w500",
  className = "",
  fallbackUrl = null,
  landscapeFallback = null,
  fallbackPosterPath = null,
  backdrop = false,
  gameProfile = "poster",
  prioritizeGameArtwork = false,
}: PosterFrameProps) {
  const [failed, setFailed] = useState(false);
  const primaryUrl = failed || kind === "game" ? null : imageUrl(path, size);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const [failedLandscape, setFailedLandscape] = useState<string | null>(null);
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  const fallbackPosterUrl = imageUrl(fallbackPosterPath, "w500");
  function hasFailed(source: string | null, failedUrl: string | null) {
    return failedUrl !== null && (kind !== "game" || failedUrl === source);
  }
  const url =
    primaryUrl ??
    (hasFailed(fallbackPosterUrl, failedPoster) ? null : fallbackPosterUrl);
  const loading = kind === "game" && prioritizeGameArtwork ? "eager" : "lazy";
  const fallbackClass =
    kind === "game" ? `game-artwork-fallback ${className}` : className;

  if (kind === "game" && !failed && isGameImageId(path)) {
    return (
      <GameArtworkImage
        id={path}
        profile={gameProfile}
        alt={`${title} poster`}
        eager={prioritizeGameArtwork}
        onUnavailable={() => setFailed(true)}
      />
    );
  }

  if (
    !url &&
    landscapeFallback &&
    !hasFailed(landscapeFallback, failedLandscape)
  ) {
    return (
      <img
        key={kind === "game" ? landscapeFallback : undefined}
        src={landscapeFallback}
        alt={`${title} artwork`}
        className={"poster-landscape " + fallbackClass}
        loading={loading}
        decoding="async"
        onError={() => setFailedLandscape(landscapeFallback)}
      />
    );
  }
  if (!url && fallbackUrl && !hasFailed(fallbackUrl, failedIcon)) {
    return (
      <img
        key={kind === "game" ? fallbackUrl : undefined}
        src={fallbackUrl}
        alt=""
        className={"poster-icon " + fallbackClass}
        loading={loading}
        decoding="async"
        onError={() => setFailedIcon(fallbackUrl)}
      />
    );
  }
  const Icon = kind === "movie" ? Film : kind === "game" ? Gamepad2 : TvMinimal;

  if (!url) {
    return (
      <div
        className={`poster-fallback ${kind} ${className}`.trim()}
        aria-hidden="true"
      >
        <Icon size={22} />
        <span>{title}</span>
      </div>
    );
  }

  return (
    <img
      key={url}
      src={url}
      alt={`${title} ${backdrop && primaryUrl ? "backdrop" : "poster"}`}
      data-artwork-role={backdrop && !primaryUrl ? "preview" : undefined}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (primaryUrl) setFailed(true);
        else setFailedPoster(url);
      }}
    />
  );
}
