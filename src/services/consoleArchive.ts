export const gameStatuses = ["Wishlist", "Playing", "Completed"] as const;
export type ConsoleStatus = (typeof gameStatuses)[number];

export const consoles = [
  { id: "xbox", label: "Xbox", slot: "xbox_status" },
  { id: "playstation", label: "PlayStation", slot: "playstation_status" },
] as const;

export type ConsolePlatform = (typeof consoles)[number]["id"];
export type ConsoleSlot = (typeof consoles)[number]["slot"];
export type ConsoleMembership = Record<ConsoleSlot, ConsoleStatus | null>;

export const noConsole: ConsoleMembership = {
  xbox_status: null,
  playstation_status: null,
};

export function consoleMembership(
  entry: Partial<ConsoleMembership>,
): ConsoleMembership {
  return {
    xbox_status: entry.xbox_status ?? null,
    playstation_status: entry.playstation_status ?? null,
  };
}

export function personalPlatforms(entry: Partial<ConsoleMembership>) {
  return consoles.flatMap(({ id, label, slot }) => {
    const status = entry[slot];
    return status ? [{ id, label, status }] : [];
  });
}

export function matchesConsole(
  entry: Partial<ConsoleMembership> & { status: string },
  platform: ConsolePlatform | "All",
  status: string,
) {
  const memberships = personalPlatforms(entry);
  if (!memberships.length)
    return platform === "All" && (status === "All" || entry.status === status);
  return memberships.some(
    (record) =>
      (platform === "All" || record.id === platform) &&
      (status === "All" || record.status === status),
  );
}
