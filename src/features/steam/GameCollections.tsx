import { Trophy } from "lucide-react";

const shelves = [
  ["game", "Xbox / PlayStation"],
  ["steam", "Steam Collection"],
  ["perfect", "Perfect Games"],
] as const;

export function GameCollections({
  current,
}: {
  current: (typeof shelves)[number][0];
}) {
  return (
    <nav className="collection-tabs" aria-label="Game collections">
      {shelves.map(([route, label]) => (
        <a
          key={route}
          href={`#${route}`}
          aria-current={route === current ? "page" : undefined}
        >
          {route === "perfect" && <Trophy size={15} aria-hidden="true" />}
          {label}
        </a>
      ))}
    </nav>
  );
}
