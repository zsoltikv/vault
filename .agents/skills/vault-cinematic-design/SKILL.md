---
name: vault-cinematic-design
description: Use for VAULT frontend and UI/UX work involving visual design, interaction, animation, graphics, or responsive layouts for desktop and iPhone.
---

# VAULT cinematic design

Design the archive as an interactive artwork that remains useful when the artwork stands still. Read the [design system](../../../docs/DESIGN_SYSTEM.md) for the reference interpretation and material palette. For major frontend work, use `$frontend-app-builder` alongside this skill; work on the authorized surface, not an unsolicited redesign.

1. Study the references and identify the archive action that should remain obvious. Before coding, develop an original visual concept for the whole requested surface and its iPhone composition. Use Image Gen for concept and artwork exploration following the builder workflow. Set the focal point, type hierarchy, material response and motion sequence together.
2. Choose a gesture that belongs to the archive. For example, a selected poster might expand into its detail backdrop while the surrounding field dissolves. Explore full-screen search and fluid mobile navigation as changes of scene, not interruptions. Carry an element across the cut so the owner can follow it back.
3. For a signature artwork, consider an original procedural 3D form: deform a wireframe organically, or let a GPU particle field disperse and reconstruct its silhouette. Explore custom WebGL shaders for grazing light, cursor-reactive lighting or layered scroll parallax. A logo or fragmented display-type sequence can echo the same rhythm; do not stack unrelated effects. Compare native browser APIs with Three.js, React Three Fiber, GSAP or Motion only for a concrete rendering or choreography need.
4. Implement the concept over usable semantic content. Search, navigation and details must respond before a reveal finishes or a renderer loads. Keep focus visible, restore it across transitions and offer touch and keyboard paths without hover or hold. Design a composed still for reduced motion and unavailable WebGL. Lazy-load expensive graphics, scale particle count and resolution to device capacity, and pause rendering offscreen or in hidden tabs. Target integrated graphics and iPhone Safari battery constraints.
5. Render the actual application. Inspect desktop and iPhone-sized screenshots alongside the concept with the builder’s visual tools. Check whether the eye finds the intended action, the artwork retains depth at both sizes, and the static version still reads. Exercise keyboard, touch and reduced motion. Correct weak decisions and inspect fresh renders; a passing build is not visual sign-off.
