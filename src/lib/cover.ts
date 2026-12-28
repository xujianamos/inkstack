export type GradientColors = { from: string; to: string };

export const GRADIENT_PALETTE: readonly GradientColors[] = [
  { from: "#ff7e5f", to: "#feb47b" },
  { from: "#667eea", to: "#764ba2" },
  { from: "#f093fb", to: "#f5576c" },
  { from: "#4facfe", to: "#00f2fe" },
  { from: "#43e97b", to: "#38f9d7" },
  { from: "#fa709a", to: "#fee140" },
  { from: "#30cfd0", to: "#330867" },
  { from: "#a8edea", to: "#fed6e3" },
  { from: "#ff9a9e", to: "#fecfef" },
  { from: "#84fab0", to: "#8fd3f4" },
];

const GRADIENT_RE = /^gradient:#([0-9a-fA-F]{6}),#([0-9a-fA-F]{6})$/;

export function buildGradientCover(colors: GradientColors): string {
  return `gradient:${colors.from.toLowerCase()},${colors.to.toLowerCase()}`;
}

export function parseGradientCover(
  value: string | null | undefined,
): GradientColors | null {
  const match = GRADIENT_RE.exec((value ?? "").trim());
  if (!match) return null;
  return { from: `#${match[1].toLowerCase()}`, to: `#${match[2].toLowerCase()}` };
}

export function isGradientCover(value: string | null | undefined): boolean {
  return parseGradientCover(value) !== null;
}

export function gradientCss(value: string | null | undefined): string | null {
  const colors = parseGradientCover(value);
  if (!colors) return null;
  return `linear-gradient(135deg, ${colors.from}, ${colors.to})`;
}

export function randomGradientColors(rng: () => number = Math.random): GradientColors {
  const index = Math.min(
    GRADIENT_PALETTE.length - 1,
    Math.max(0, Math.floor(rng() * GRADIENT_PALETTE.length)),
  );
  return { ...GRADIENT_PALETTE[index] };
}

export function isValidCoverValue(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (trimmed.startsWith("/")) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return isGradientCover(trimmed);
}
