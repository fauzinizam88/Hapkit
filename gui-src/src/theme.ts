/**
 * Read design tokens (defined once in index.css @theme) from JavaScript,
 * for places CSS cannot reach, such as three.js materials.
 */
export function token(name: string, fallback = "#000000"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** CSS var() reference, for SVG and inline styles that do understand CSS. */
export const cssVar = (name: string) => `var(${name})`;
