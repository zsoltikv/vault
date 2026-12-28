# Product contract

VAULT — Your media. Your universe. One explicitly authorized owner tracks movies, television series and video games. English UI, Hungarian owner communication. Prioritize iPhone without compromising desktop, laptop or tablet. Host the public shell on GitHub Pages at /vault/; target zero recurring cost. Do not introduce paid services without permission.

| Area          | Required behavior                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard     | Collection overview, statistics, Currently Watching, media watchlist and console queues.                                                                   |
| Movies        | TMDB search/add, posters and backdrops, genres, description, release date and runtime. Watchlist or Watched.                                               |
| TV Shows      | TMDB search/add with artwork and metadata. Watchlist, Watching or Completed. Track individual seasons, never episodes.                                     |
| Games         | Xbox / PlayStation (manual, IGDB-backed), Steam Collection and Perfect Games (verified Steam view). Never infer manual completion from provider telemetry. |
| Global search | Find all three media types, show artwork and relevant metadata, add with a chosen status.                                                                  |
| Settings      | GitHub sign-in, synchronization/account state, Steam integration, versioned JSON backup export/import and required API attribution.                        |

Supabase Auth (GitHub OAuth), backend owner authorization, PostgreSQL and RLS guard every personal collection. Restore synced records after Safari website-data deletion and reauthentication. Browser storage must not be authoritative. Privileged API credentials stay server-side only. Private collection data must never enter the public repository.

The [owner's versioned JSON backup](BACKUP_RESTORE.md) is a private, unencrypted archive snapshot. Restore requires a read-only preview and explicit confirmation, preserves existing conflicting values, and does not restore provider telemetry or infrastructure state.

Deliver an installable PWA under `/vault/`. Offline navigation shows a connection notice, not private records. Provide responsive desktop navigation and mobile bottom navigation, clear loading/empty/error/success states, and accessible motion as specified in the design system.

Out of scope: ratings, favorites, personal reviews/notes, completion dates, episode tracking, public registration and multi-user operation. The signed-out screen provides owner access without displaying private collection data.

Visual identity: the [Crimson CRT archive](DESIGN_SYSTEM.md) continues the approved opening across the Origin and owner workspace. Keep the independent desktop and phone layouts, the cinematic game profile and all collection behavior.

## Game collection contexts

Xbox / PlayStation is manual and IGDB-backed. Select either or both consoles and assign Wishlist, Playing or Completed per platform. Platform selection is personal, not inferred from IGDB catalog platforms. Existing unassigned titles and their saved statuses remain accessible. Clearing the last platform leaves the title unassigned; removing the title itself requires confirmation. Legacy Backlog values are readable by the system and replaceable, but are not an active status or filter. Steam Collection remains independent; a console status never changes Steam or creates a verified Perfect Game. No Xbox or PlayStation account, library or achievement integration exists.

## Approved Steam scope (future games phase)

Using official Steam Web API data where available, display profile/avatar, owned games and supported free-to-play games, and artwork (Steam AppIDs remain internal). Record total and last-two-week playtime, last played time, and available Windows, Linux, macOS and Steam Deck playtime without assuming metrics are additive. Include locked/unlocked achievements, names, descriptions, icons, unlock times, global rarity, per-game completion and perfect games.

The gaming dashboard will show total games, aggregate playtime, unlocked achievements, perfect games, most/recently played games, completion progress and rarest unlocked achievements, with individual game pages. A perfect game means all known achievements unlocked with a complete nonempty denominator; it never sets the manual Completed status.

Initial import, manual refresh and server-side daily synchronization must respect privacy, API terms and availability. Automatic synchronization is disabled until hosted activation and runs independently of the browser and owner session once enabled. Batch, cache, incrementally refresh and rate-limit. Preserve last known values on temporary failure. Unknown is not zero. Never ask for a Steam password.
