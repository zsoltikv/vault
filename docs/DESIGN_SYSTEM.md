# Design language

Obsidian #080809 is the canvas; Surface #121214 anchors cards. Gold #D4AF37 marks the identity, Champagne #F2D58A highlights artwork and italic display text, Platinum #F5F5F5 carries primary text. Pair editorial serif display with restrained sans-serif UI. Phase 1 uses local font fallbacks, a geometric V monogram, a bordered eclipse print and a triptych of collection spaces. No stock imagery or provider data.

Maintain a strong headline, generous negative space and readable contrast. Use soft shadows, subtle glass and cinematic gradients without obscuring text. Desktop layouts can sit side by side; on iPhone stack content in reading order. Future actionable controls need visible focus, accessible names and comfortable touch targets. Static shelves must not masquerade as buttons.

Phase 1 uses a short brand/hero reveal. Future layers: ambient aurora and sparse gold particles, pointer-only 3D card tilt and magnetic buttons, shared-element and page transitions, changing media backdrops, animated statistics and skeleton loading. Motion or GSAP only where justified. Prefer transforms and opacity; disable nonessential motion under prefers-reduced-motion, avoid hover-only actions, and measure on real mobile hardware before enabling continuous effects.

The owner-access panel retains the launch artwork and prioritizes a single English sign-in action. In future game detail and dashboard views use black/gold typography, accessible progress labels, distinct last-sync/stale indicators, and “Unavailable” rather than zero for missing telemetry. Keep “Perfect game” visually separate from manual library status.

## Cinematic workspace

The owner dashboard pairs the VAULT monogram with a locally drawn layered mountain panorama. This is editorial artwork, never a provider poster. Champagne display serifs sit above an obsidian canvas; thin rules separate counts and queues instead of enclosing every metric in a card. Type-tinted titles identify entries without inventing artwork. Browser-native modal dialogs, search, filters and select controls retain keyboard support. Use sidebar navigation above 850px, safe-area bottom tabs below it. Bounded light/particle drift, staggered reveals and short count animations enhance the dashboard; reduced motion uses static content, and hover effects require a fine pointer. No animation runtime, external font or image service is needed.

## Experimental cinematic direction (planned, Phase 4C)

In the Accademia del Lusso reference, a figure almost disappears into black; close-set points reveal the folds of a garment where the light catches it. Broken serif strokes cross the figure and the empty field on a different plane. A few hairline rules and small, intact labels hold that unstable composition together. Borrow the tension between mass and void, not the figure, branding, layout or red palette.

Treat the archive like a gallery rather than a dashboard template. Give one work visual weight and let adjacent titles form a readable index, not a wall of identical rounded cards. Use the existing Gold like exposed metal: a narrow edge catches Champagne light while the rest recedes into Obsidian. Reserve Platinum for reading. Let expressive type fragment at a scene change, never in the only readable title, status or control. A quiet Surface behind controls is more useful than a decorative gradient blob.

Compose for the task rather than leading every view with a hero. On iPhone, change the crop and the balance of empty space instead of shrinking the desktop tableau. The [project skill](../.agents/skills/vault-cinematic-design/SKILL.md) covers motion, rendering fallbacks and visual review.
