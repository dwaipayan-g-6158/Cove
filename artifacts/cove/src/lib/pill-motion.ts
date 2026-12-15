import { useReducedMotion } from "framer-motion";

/**
 * The spring behind every sliding "selected" highlight (group tabs on Home, the current page in the sidebar).
 * Critically damped (damping = 2 * sqrt(stiffness)): it settles without overshooting, so the highlight never
 * bounces past its target.
 */
const PILL_SPRING = { type: "spring", stiffness: 500, damping: 45 } as const;
const INSTANT = { duration: 0 } as const;

/** The transition for a `layoutId` highlight: the shared spring, or an instant jump for reduced motion. */
export function usePillTransition() {
  return useReducedMotion() ? INSTANT : PILL_SPRING;
}
