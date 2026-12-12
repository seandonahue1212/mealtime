---
name: mobile-feedback
description: Refine touch feedback in a mobile web interface or iOS web view. Use for buttons that feel flat, missed taps, uncertain saves or hard-to-reach targets.
---

# Mobile feedback

This is a text-only checklist. It has no dependencies, hooks, setup commands or remote inputs.

1. Inspect a primary button, a secondary choice, an icon, a toggle and a scrolling row. Trace what happens on contact, release, cancellation, wait, success and failure.
2. Preserve the palette. Use solid cherry red for primary actions and soft gray for secondary controls. Keep surfaces matte, without gradients, bevels or highlights. On press, reduce the subtle neutral shadow, darken the surface and move it down slightly. Keep rows flat until touched. Use consistent lighting and one prominent action per decision.
3. Show contact immediately. Keep the hit region stable and target at least 44 points where possible. Keep actions on native click so keyboard and assistive input still work. Cancel visual feedback on scroll, pointer cancellation, leaving the target or losing focus. Do not delay navigation for an animation.
4. If work takes time, identify the pending action in place and announce it. Prevent duplicate submissions. On failure, restore the control and retain the user's input. Give success feedback only after acceptance.
5. Use system selection feedback when a choice changes. Use a distinct confirmation sparingly. Keep visual cues usable with haptics off. With reduced motion, keep contrast changes and remove decorative travel.
6. Check still and pressed screens on a phone viewport. Exercise touch, drag away, scroll, rapid taps, keyboard, slow replies, retry and reduced motion. Check map pins and other positioned controls for movement. Report which tests used emulation.

## Basis

- [Apple button guidance](https://developer.apple.com/design/human-interface-guidelines/buttons)
- [Apple haptic guidance](https://developer.apple.com/design/human-interface-guidelines/playing-haptics)
- [Interaction to Next Paint](https://web.dev/articles/optimize-inp/)
- [WCAG pointer cancellation](https://www.w3.org/TR/WCAG22/#pointer-cancellation)
- [Reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion)
