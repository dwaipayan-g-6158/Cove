// Calm backgrounds: slow, quiet scenes built from CSS layers. There is no animation loop here. Each layer is one
// element with a long CSS animation (calm.css), so an idle tab does no script work, and styles.css already stops
// every animation when the system asks for reduced motion.

/** @typedef {{ id: string, name: string, base: string, art: string, layers: number, vars?: (i: number) => Record<string, string> }} CalmScene */

/**
 * base: solid colour under the layers. art: a CSS background-image value for the swatch in Customize.
 * vars: optional, the CSS custom properties for layer i. They must depend only on i, so a scene looks the same on every load.
 * @type {CalmScene[]}
 */
export const CALM_SCENES = [
  {
    id: "mist",
    name: "Mist",
    base: "#0b2e36",
    layers: 3,
    art: "radial-gradient(ellipse 60% 55% at 28% 32%, #2fa7a0aa, transparent 70%), radial-gradient(ellipse 55% 50% at 74% 68%, #1d5f8aaa, transparent 70%), radial-gradient(ellipse 40% 35% at 62% 22%, #ffb47a55, transparent 70%)",
  },
  {
    id: "tide",
    name: "Tide",
    base: "#08262f",
    layers: 3,
    art: "radial-gradient(ellipse 120% 40% at 50% 62%, #3aa6a0aa, transparent 70%), radial-gradient(ellipse 120% 35% at 50% 86%, #2b7fa0cc, transparent 70%)",
  },
  {
    id: "ripples",
    name: "Ripples",
    base: "#0a2a33",
    layers: 3,
    art: "radial-gradient(ellipse 30% 14% at 30% 38%, transparent 60%, #bee8e688 63%, transparent 67%), radial-gradient(ellipse 38% 17% at 68% 62%, transparent 60%, #bee8e688 63%, transparent 67%)",
  },
  {
    id: "fireflies",
    name: "Fireflies",
    base: "#14152e",
    layers: 14,
    art: "radial-gradient(circle at 24% 60%, #ffe0a0 0 2px, transparent 6px), radial-gradient(circle at 70% 34%, #ffe0a0 0 2px, transparent 6px), radial-gradient(circle at 52% 76%, #ffe0a0 0 2px, transparent 6px), linear-gradient(180deg, #14152e, #2a2a52)",
    vars: (i) => {
      const f = (k) => (((i + 1) * k) % 1); // fixed irrational steps spread the dots evenly, with no randomness
      return {
        "--x": `${(4 + f(0.6180339887) * 92).toFixed(2)}%`,
        "--y": `${(35 + f(0.5773502692) * 60).toFixed(2)}%`,
        "--dur": `${(40 + f(0.4142135624) * 30).toFixed(1)}s`,
        "--delay": `-${(f(0.7320508076) * 70).toFixed(1)}s`,
        "--drift": `${((f(0.1415926536) - 0.5) * 12).toFixed(2)}vw`,
      };
    },
  },
];

/** The scene for an id; a missing or unknown id (for example prefs written by another version) gives the first scene. */
export function getScene(id) {
  return CALM_SCENES.find((s) => s.id === id) || CALM_SCENES[0];
}

/** Puts the scene's layers into `bg`. Calling it again for the scene already shown does nothing, so the layers (and their animations) keep going. */
export function mountScene(bg, id) {
  const scene = getScene(id);
  if (bg.dataset.scene === scene.id) return;
  bg.dataset.scene = scene.id;
  bg.replaceChildren(
    ...Array.from({ length: scene.layers }, (_, i) => {
      const layer = document.createElement("i");
      layer.className = "layer";
      layer.style.setProperty("--i", String(i));
      for (const [k, v] of Object.entries(scene.vars?.(i) ?? {})) layer.style.setProperty(k, v);
      return layer;
    }),
  );
}

/** Removes the scene and every layer from `bg`. */
export function clearScene(bg) {
  delete bg.dataset.scene;
  bg.replaceChildren();
}
