---
name: vault-emblem-lighting
description: Use for cinematic VAULT emblem look development, chrome or brushed silver, 3D logo choreography, reflections and volumetric light in browser scenes.
---

# Emblem look development

1. Locate the approved original emblem and compare its silhouette and negative space with the reference at final display size. Keep paths, aspect and viewBox intact. If missing, report the gap rather than tracing a substitute. Start with a flat, readable still on deep black.
2. For real geometry, validate winding, counters, normals and bevel width in neutral light. Keep bevels narrower than the thinnest stroke. Frame the whole swept silhouette in both desktop and phone crops; pivot around the visual center.
3. For Three.js PBR, start with a neutral metal (metalness 1), compare roughness 0.12 and 0.32 under identical exposure. Use linear lighting, sRGB color output and non-color roughness maps. Reflect broad white cards and black flags via a prefiltered environment. A black environment cannot describe polished chrome. Move one strip reflection across the bevel; reserve crimson for a narrow rim. Check clipping and dark-edge separation before adding bloom.
4. Distinguish surface light from haze. Try a masked depth-faded cone first; label it an approximation. For actual scattering, bound the ray to the light volume and opaque scene depth, accumulate attenuated light front to back and terminate at low transmittance. Compare half resolution against no haze on phone; reject halos, banding or washed blacks.
5. Stage silhouette → moving highlight → settled mark. Animate the light or a small rigid turn, not path distortion. Inspect start, brightest frame and hold against the approved still. Keep text and controls outside the canvas. Provide the still immediately for reduced motion, context loss and load failure. Measure frame cost with effects toggled separately; stop idle rendering and dispose GPU resources.
