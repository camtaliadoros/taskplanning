/** Colours for an area's cards. Known areas use theme tokens (light and dark); others use their own colour. */
export function areaStyle(name: string, colour: string) {
  const key = name.toLowerCase();
  if (["work", "home", "personal"].includes(key)) {
    return {
      dot: `var(--${key})`,
      tint: `var(--${key}-tint)`,
      ink: `var(--${key}-ink)`,
      line: `var(--${key}-line)`,
    };
  }
  return { dot: colour, tint: `color-mix(in srgb, ${colour} 12%, var(--surface))`, ink: "var(--ink)", line: `color-mix(in srgb, ${colour} 35%, var(--surface))` };
}
