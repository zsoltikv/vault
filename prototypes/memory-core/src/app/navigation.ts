export const routeNames = [
  "overview",
  "movies",
  "tv",
  "games",
  "steam",
  "perfect",
  "settings",
] as const;
export type Route = (typeof routeNames)[number];

export function currentRoute(): Route {
  return (
    routeNames.find((route) => location.hash === `#/${route}`) ?? "overview"
  );
}
