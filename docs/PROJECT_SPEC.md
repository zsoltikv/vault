# Product contract

VAULT — Your media. Your universe. One explicitly authorized owner tracks movies, television series and video games. English UI, Hungarian owner communication. Prioritize iPhone without compromising desktop, laptop or tablet. Host the public shell on GitHub Pages at /vault/; target zero recurring cost. Do not introduce paid services without permission.

| Area          | Required behavior                                                                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard     | Collection overview, statistics, recently added titles, currently watching and playing.                                                                                                                                 |
| Movies        | TMDB search/add, posters and backdrops, genres, description, release date and runtime. Watchlist or Watched.                                                                                                            |
| TV Shows      | TMDB search/add with artwork and metadata. Watchlist, Watching or Completed. Track individual seasons, never episodes.                                                                                                  |
| Games         | IGDB search/add. Wishlist, Backlog, Playing or Completed. Import Steam library and investigate Xbox previously played history. Deduplicate; preserve manual status. Ownership or playtime alone never means completion. |
| Global search | Find all three media types, show artwork and relevant metadata, add with a chosen status.                                                                                                                               |
| Settings      | GitHub sign-in, synchronization/account state, Steam and feasible Xbox integration, versioned JSON backup export/import and required API attribution.                                                                   |

Supabase Auth (GitHub OAuth), backend owner authorization, PostgreSQL and RLS guard every personal collection. Restore synced records after Safari website-data deletion and reauthentication. Browser storage must not be authoritative. Privileged API credentials stay server-side only. Private collection data must never enter the public repository.

Deliver an installable PWA; offline behavior is not required. Provide responsive desktop navigation and mobile bottom navigation, clear loading/empty/error/success states, and accessible motion as specified in the design system.

Out of scope: ratings, favorites, personal reviews/notes, completion dates, episode tracking, user-facing gameplay time, public registration and multi-user operation. Phase 1 contains tooling, documentation, deployment configuration and a temporary launch screen only.
