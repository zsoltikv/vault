# VAULT Creative Studio

Invoke with `$skill-name` followed by the surface, reference and requested outcome. Example: `$web-motion-auditor Review the supplied capture for interruption risks; no edits.` Start with VAULT direction and add only the specialist needed. Review requests stay read-only. No skill authorizes package installation, deployment or changes to the approved intro or Cinematic Game Profile.

| Invoke | Task |
| --- | --- |
| [$vault-token-economy](vault-token-economy/SKILL.md) | Scope and verification for every task |
| [$vault-cinematic-design](vault-cinematic-design/SKILL.md) | Art direction, approved desktop and iPhone compositions, deep black, crimson and silver |
| [$live-site-visual-audit](live-site-visual-audit/SKILL.md) | Compare each render to its own approved reference; rank differences |
| [$motion-director](motion-director/SKILL.md) | Narrative beats, attention, timing and stack choice |
| [$vault-vector-timeline](vault-vector-timeline/SKILL.md) | CSS, SVG, Web Animations and optional GSAP sequencing |
| [$vault-emblem-lighting](vault-emblem-lighting/SKILL.md) | Original emblem, chrome, bevels, lighting and haze |
| [$three-js](three-js/SKILL.md) | Renderer, WebGL resources, shaders and device limits |
| [$threejs-animation](threejs-animation/SKILL.md) | Imported clips, mixer weights and deterministic playback |
| [$playwright-visual-qa](playwright-visual-qa/SKILL.md) | Repeatable desktop and iPhone captures; rerender after fixes |
| [$web-motion-auditor](web-motion-auditor/SKILL.md) | Interruption, motion preference, touch and frame evidence |
| [$frontend-accessibility-review](frontend-accessibility-review/SKILL.md) | Keyboard, semantics, zoom and contrast |
| [$frontend-performance-audit](frontend-performance-audit/SKILL.md) | Load, interaction, bundle and trace comparisons |

Use the existing Playwright projects (desktop Chromium and iPhone WebKit emulation, not real hardware). Keep captures private. No added runtime, CLI or API keys. GSAP and Three.js are optional topics, not installed libraries. The existing major-UI workflow also names $frontend-app-builder; it is not bundled here. Reload Codex if discovery is stale.

## Source review (2026-12-27)

Manual Markdown selection only; no upstream installers or executable assets. Dates below are latest visible commit dates, not support guarantees. Keep the included licenses. Recheck upstream changes, links and scope before updating.

- [frankxai](https://github.com/frankxai/awesome-motion-design-agent-skills/tree/0e41bef434ab6e868e3522b822a2667be6b043a5/skills), CC0, Dec 27: motion-director and web-motion-auditor with local rubrics; removed unrelated release thresholds and clarified planning scope. Omitted brand-specific, generative and Remotion workflows.
- [argenr123-cmd](https://github.com/argenr123-cmd/codex-frontend-skills/tree/375de0a1e6eee8478e728abe35a0417415f242d9/plugins), MIT, Jun 2: six non-VAULT rows other than the two above. Localized review references to official sources and narrowed edit/renderer defaults. No marketplace, source packs, overlapping generalists or framework installs.
- [igorls](https://github.com/igorls/motion-graphics/tree/27c452617fd6cf9d3312b4b3ea4d54cfd614da07), MIT, Dec 13: music-first video pipeline and Bun tooling rather than interactive UI.
- [WhoJay0609](https://github.com/WhoJay0609/code-video/tree/db251a1db64b7d347e8702e2a284d8ff33862827), MIT, Nov 26: rendered shorts and optional Python tooling, not browser QA.
- [RitvikChunamari](https://github.com/RitvikChunamari/rcs-frontend-skill/tree/18663cfff2564a306431663e7c4d151400b104bb), MIT, Nov 17: broad frontend direction overlaps the approved VAULT workflow.
- [nazeeh111](https://github.com/nazeeh111/adaptive-animation-skill): Git and API unavailable (404); contents, maintenance and rights unverified.

The two new vault-prefixed specialists are original project guidance, not upstream packages.

## Recommended cinematic workflow

Skills guide work only within the requested scope. They never authorize unrelated edits. Keep both Cinematic Opening versions and the approved Game Profile intact unless separately requested.

1. **References** — $live-site-visual-audit: identify focal points, scale and contrast separately for each approved viewport.
2. **Composition** — $vault-cinematic-design: translate those observations into hierarchy, negative space and a readable still.
3. **Identity** — pair $vault-cinematic-design with $vault-emblem-lighting to check the original mark, proportions and cutouts before extrusion.
4. **Look development** — combine $vault-emblem-lighting and $three-js for silver reflections, crimson rim light and restrained haze.
5. **Choreography** — $motion-director: specify beats, interruptions and a reduced-motion alternative.
6. **Browser implementation** — choose $vault-vector-timeline for CSS/SVG or $three-js for spatial work; add $threejs-animation for imported clips.
7. **Inspection** — pair $playwright-visual-qa with $live-site-visual-audit at matched desktop and phone frames.
8. **Validation** — combine $web-motion-auditor with $frontend-performance-audit and $frontend-accessibility-review for frame traces, focus, touch and reduced motion.
9. **Approval** — use $vault-cinematic-design to review fresh renders against both originals. Record deviations and outstanding device checks; a green build is not visual approval.
