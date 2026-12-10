export const groups = [
  "Movies",
  "TV Shows",
  "My Collection",
  "Steam Collection",
] as const;
export type Group = (typeof groups)[number];

export const statuses = {
  Movies: ["Watchlist", "Watched"],
  "TV Shows": ["Watchlist", "Watching", "Completed"],
  "My Collection": ["Wishlist", "Backlog", "Playing", "Completed"],
  "Steam Collection": [
    "Unassigned",
    "Wishlist",
    "Backlog",
    "Playing",
    "Completed",
  ],
} as const satisfies Record<Group, readonly string[]>;

export type Achievement = {
  name: string;
  description: string;
  rarity: number;
  unlocked: boolean;
};

type SteamRecord = {
  hours: number | null;
  recentHours: number | null;
  lastPlayed: string | null;
  achievements: readonly Achievement[] | null;
};

export type Entry = {
  id: string;
  group: Group;
  title: string;
  year: number;
  genre: string;
  description: string;
  art: number;
  status: string;
  runtime?: number;
  seasons?: readonly boolean[];
  steam?: SteamRecord;
  saved: boolean;
};

function stamp(
  group: Group,
  id: string,
  title: string,
  year: number,
  genre: string,
  description: string,
  art: number,
  status: string,
  extra: Pick<Entry, "runtime" | "seasons" | "steam"> = {},
  saved = true,
): Entry {
  return {
    group,
    id,
    title,
    year,
    genre,
    description,
    art,
    status,
    saved,
    ...extra,
  };
}

const films = [
  stamp(
    "Movies",
    "long-field",
    "The Long Field",
    2023,
    "Drama",
    "Returning to the valley where he grew up, a quiet surveyor finds the flowers have overtaken every road but one.",
    1,
    "Watched",
    { runtime: 111 },
  ),
  stamp(
    "Movies",
    "marble-city",
    "Marble City",
    2021,
    "Mystery",
    "An architect charts the ruins of a coastal colonnade, finding a room that never appears twice on the same plan.",
    2,
    "Watchlist",
    { runtime: 138 },
  ),
  stamp(
    "Movies",
    "red-woods",
    "The Red Woods",
    2022,
    "Thriller",
    "A fire lookout follows a trail of recordings through a forest that should have gone silent.",
    3,
    "Watched",
    { runtime: 104 },
  ),
  stamp(
    "Movies",
    "salt-stone",
    "Salt and Stone",
    2020,
    "Drama",
    "On the last day of the ferry service, two strangers wait for a crossing that may never come.",
    4,
    "Watchlist",
    { runtime: 98 },
  ),
  stamp(
    "Movies",
    "silver-tide",
    "Silver Tide",
    2025,
    "Science Fiction",
    "A lone astronomer finds that the moon's shadow is moving against the tide.",
    7,
    "Watchlist",
    { runtime: 121 },
    false,
  ),
];

const shows = [
  stamp(
    "TV Shows",
    "northward-road",
    "The Northward Road",
    2024,
    "Drama",
    "A pair of couriers cross a winter mountain pass to reconnect isolated settlements.",
    5,
    "Watching",
    { seasons: [true, false, false] },
  ),
  stamp(
    "TV Shows",
    "still-water",
    "House of Still Water",
    2023,
    "Mystery",
    "An empty house and its reflecting pool keep drawing the same family back each autumn.",
    6,
    "Watching",
    { seasons: [true, true, false, false] },
  ),
  stamp(
    "TV Shows",
    "moon-atlas",
    "The Moon Atlas",
    2025,
    "Science Fiction",
    "A salt-flat observatory keeps a record of every object that returns from the dark.",
    7,
    "Watching",
    { seasons: [true, false] },
  ),
  stamp(
    "TV Shows",
    "below-quiet",
    "Below the Quiet",
    2022,
    "Thriller",
    "In the silence of a deep-sea chamber, a diver hears a distress call from her own future.",
    8,
    "Watchlist",
    { seasons: [false, false] },
  ),
  stamp(
    "TV Shows",
    "farther-shore",
    "The Farther Shore",
    2026,
    "Drama",
    "Two siblings inherit a lighthouse whose beam no longer reaches the sea.",
    4,
    "Watchlist",
    { seasons: [false] },
    false,
  ),
];

const manual = [
  stamp(
    "My Collection",
    "m-emberfall",
    "Emberfall",
    2024,
    "Adventure",
    "Follow a light through the decommissioned Ember transit station.",
    9,
    "Backlog",
  ),
  stamp(
    "My Collection",
    "m-goldkeep",
    "Goldkeep",
    2025,
    "Role-playing",
    "Carry a map of an old kingdom into its last surviving citadel.",
    10,
    "Playing",
  ),
  stamp(
    "My Collection",
    "m-pale-crossing",
    "Pale Crossing",
    2022,
    "Exploration",
    "Walk an uncanny winter wood where the paths remember your choices.",
    11,
    "Completed",
  ),
  stamp(
    "My Collection",
    "m-hollow-ice",
    "Hollow Ice",
    2026,
    "Puzzle",
    "Chart a glacier's hidden chambers by their echoes.",
    12,
    "Wishlist",
  ),
  stamp(
    "My Collection",
    "m-echo-field",
    "Echo Field",
    2025,
    "Exploration",
    "Recover scraps of a vanished landscape from an overgrown listening post.",
    1,
    "Wishlist",
    {},
    false,
  ),
];

const steamTitles = [
  ["Emberfall", 9, 128.4, "Playing"],
  ["Cinder Reach", 10, 74.1, "Unassigned"],
  ["The Quiet Shore", 4, 56.7, "Backlog"],
  ["Lattice", 2, 32.9, "Unassigned"],
  ["Iron Verge", 12, 21.4, "Playing"],
  ["Pale Crossing", 11, 18.5, "Completed"],
  ["Noon Meridian", 7, 17.1, "Unassigned"],
  ["Deep Signal", 8, 8.2, "Backlog"],
  ["Red Transit", 3, null, "Unassigned"],
] as const;

const achievementNames = [
  ["First Light", "Find the entrance and record the first signal.", 72.4],
  ["Off the Map", "Discover a route beyond the marked boundary.", 18.6],
  ["Last Ascent", "Reach the final observation point.", 5.2],
  ["No Witness", "Complete the final route without raising an alert.", 1.8],
] as const;

const steam = steamTitles.map(([title, art, hours, status], index) =>
  stamp(
    "Steam Collection",
    `steam-${index + 1}`,
    title,
    title === "Pale Crossing" ? 2022 : 2024,
    "Adventure",
    title === "Emberfall"
      ? "Follow a light through the decommissioned Ember transit station."
      : "Follow the scattered signals across a remote landscape and discover what remains.",
    art,
    status,
    {
      steam: {
        hours,
        recentHours: hours === null ? null : index < 3 ? 4.5 - index : 0,
        lastPlayed:
          hours === null
            ? null
            : index < 3
              ? `December ${9 - index}, 2026`
              : "November 30, 2026",
        achievements:
          hours === null
            ? null
            : achievementNames.map(
                ([name, description, rarity], achievementIndex) => ({
                  name,
                  description,
                  rarity,
                  unlocked: index < 7 || achievementIndex < 2,
                }),
              ),
      },
    },
  ),
);

export const initialArchive = [...films, ...shows, ...manual, ...steam];

export function isPerfect(entry: Entry) {
  const achievements = entry.steam?.achievements;
  return Boolean(
    achievements?.length &&
    achievements.every((achievement) => achievement.unlocked),
  );
}

export function matches(entry: Entry, query: string) {
  return query
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .every((part) =>
      `${entry.title} ${entry.year} ${entry.genre}`
        .toLocaleLowerCase()
        .includes(part),
    );
}

export function stressArchive(): Entry[] {
  return Array.from({ length: 260 }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    const title =
      index === 0
        ? "Archive Study 001: A Long Title for Testing the Edge of the Frame"
        : `Archive Study ${number}`;
    return stamp(
      "Movies",
      `study-${number}`,
      title,
      2025 - (index % 20),
      "Drama",
      "Synthetic layout test record.",
      index % 9 === 0 ? 0 : (index % 12) + 1,
      index % 2 === 0 ? "Watchlist" : "Watched",
    );
  });
}
