# Product contract

VAULT — Your media. Your universe. One explicitly authorized owner tracks movies, television series and video games. English UI, Hungarian owner communication. Prioritize iPhone without compromising desktop, laptop or tablet. Host the public shell on GitHub Pages at /vault/; target zero recurring cost. Do not introduce paid services without permission.

| Area          | Required behavior                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard     | Collection overview, statistics, recently added titles, currently watching and playing.                                                                                                          |
| Movies        | TMDB search/add, posters and backdrops, genres, description, release date and runtime. Watchlist or Watched.                                                                                     |
| TV Shows      | TMDB search/add with artwork and metadata. Watchlist, Watching or Completed. Track individual seasons, never episodes.                                                                           |
| Games         | Two independent contexts: My Collection (manual, IGDB-backed) and Steam Collection. Track Wishlist, Backlog, Playing or Completed independently. Never infer completion from provider telemetry. |
| Global search | Find all three media types, show artwork and relevant metadata, add with a chosen status.                                                                                                        |
| Settings      | GitHub sign-in, synchronization/account state, Steam integration, versioned JSON backup export/import and required API attribution.                                                              |

Supabase Auth (GitHub OAuth), backend owner authorization, PostgreSQL and RLS guard every personal collection. Restore synced records after Safari website-data deletion and reauthentication. Browser storage must not be authoritative. Privileged API credentials stay server-side only. Private collection data must never enter the public repository.

The [owner's versioned JSON backup](BACKUP_RESTORE.md) is a private, unencrypted archive snapshot. Restore requires a read-only preview and explicit confirmation, preserves existing conflicting values, and does not restore provider telemetry or infrastructure state.

Deliver an installable PWA under `/vault/`. Offline navigation shows a connection notice, not private records. Provide responsive desktop navigation and mobile bottom navigation, clear loading/empty/error/success states, and accessible motion as specified in the design system.

Out of scope: ratings, favorites, personal reviews/notes, completion dates, episode tracking, public registration and multi-user operation. Phase 1 contains tooling, documentation, deployment configuration and a temporary launch screen only.

Visual identity: follow the approved [Image Gateway design system](DESIGN_SYSTEM.md) and its independent desktop and iPhone references. This approval changes presentation targets, not collection behavior.

## Game collection contexts

My Collection is manually managed and IGDB-backed. Steam Collection owns its imported library. Xbox and PlayStation integrations are excluded. The same IGDB title may have a separate record and status in each context. Deduplicate within each context only; never automatically merge across contexts. Shared IGDB catalog metadata is encouraged, but ownership, playtime, achievements, activity and statistics remain separate. Provider authentication, synchronization, caching, errors and refreshes are independent; one provider failing or disconnecting must not affect another context. Movie and TV behavior is unchanged.

## Approved Steam scope (future games phase)

Using official Steam Web API data where available, display profile/avatar, owned games and supported free-to-play games, Steam App IDs and artwork. Record total and last-two-week playtime, last played time, and available Windows, Linux, macOS and Steam Deck playtime without assuming metrics are additive. Include locked/unlocked achievements, names, descriptions, icons, unlock times, global rarity, per-game completion and perfect games.

The gaming dashboard will show total games, aggregate playtime, unlocked achievements, perfect games, most/recently played games, completion progress and rarest unlocked achievements, with individual game pages. A perfect game means all known achievements unlocked with a complete nonempty denominator; it never sets the manual Completed status.

Initial import, manual refresh and server-side daily synchronization must respect privacy, API terms and availability. Automatic synchronization is disabled until hosted activation and runs independently of the browser and owner session once enabled. Batch, cache, incrementally refresh and rate-limit. Preserve last known values on temporary failure. Unknown is not zero. Never ask for a Steam password.
