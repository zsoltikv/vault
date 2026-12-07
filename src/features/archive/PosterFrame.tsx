import { useState } from "react";
import { Film, TvMinimal } from "lucide-react";
import { imageUrl, type Kind } from "../../services/tmdb";

export function PosterFrame({
  path,
  title,
  kind,
  size = "w500",
  className = "",
}: {
  path: string | null;
  title: string;
  kind: Kind;
  size?: "w185" | "w500" | "w780";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = failed ? null : imageUrl(path, size);
  const Icon = kind === "movie" ? Film : TvMinimal;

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
      src={url}
      alt={`${title} poster`}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
