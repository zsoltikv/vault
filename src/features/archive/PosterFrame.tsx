import { useState } from "react";
import { Film, Gamepad2, TvMinimal } from "lucide-react";
import { imageUrl, type Kind } from "../../services/tmdb";
import { gameImageUrl } from "../../services/igdb";

export function PosterFrame({
  path,
  title,
  kind,
  size = "w500",
  className = "",
  fallbackUrl = null,
  landscapeFallback = null,
  fallbackPosterPath = null,
  backdrop = false,
}: {
  path: string | null;
  title: string;
  kind: Kind | "game";
  size?: "w185" | "w500" | "w780";
  className?: string;
  fallbackUrl?: string | null;
  landscapeFallback?: string | null;
  fallbackPosterPath?: string | null;
  backdrop?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const primaryUrl = failed
    ? null
    : kind === "game"
      ? gameImageUrl(path, "cover_big")
      : imageUrl(path, size);
  const [posterFailed, setPosterFailed] = useState(false);
  const [landscapeFailed, setLandscapeFailed] = useState(false);
  const url =
    primaryUrl ?? (posterFailed ? null : imageUrl(fallbackPosterPath, "w500"));
  const [iconFailed, setIconFailed] = useState(false);
  if (!url && landscapeFallback && !landscapeFailed) {
    return (
      <img
        src={landscapeFallback}
        alt={`${title} artwork`}
        className={"poster-landscape " + className}
        loading="lazy"
        decoding="async"
        onError={() => setLandscapeFailed(true)}
      />
    );
  }
  if (!url && fallbackUrl && !iconFailed) {
    return (
      <img
        src={fallbackUrl}
        alt=""
        className={"poster-icon " + className}
        loading="lazy"
        decoding="async"
        onError={() => setIconFailed(true)}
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
        else setPosterFailed(true);
      }}
    />
  );
}
