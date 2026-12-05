// Page geometry used by the image checks (W111, W112).
// The classic template uses these sizes and margins; other templates will declare their own.

export interface PageGeometry {
  /** Trim size in millimetres. */
  width: number;
  height: number;
  /** Bleed on each side, in millimetres. */
  bleed: number;
  /** Width of the text column, in millimetres. */
  column: number;
}

const SIZES: Record<string, [number, number]> = {
  a4: [210, 297],
  a5: [148, 210],
  a6: [105, 148],
  b5: [176, 250],
  letter: [215.9, 279.4],
  digest: [139.7, 215.9],
  "6x9in": [152.4, 228.6],
};

export const CLASSIC_MARGIN_MM = 15;
export const DEFAULT_PAGE = "a5";
export const DEFAULT_BLEED_MM = 3;

/** Parses a length such as "3mm", "0.125in" or "1cm" into millimetres. */
export function lengthMm(text: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|pt)\s*$/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case "mm":
      return n;
    case "cm":
      return n * 10;
    case "in":
      return n * 25.4;
    default:
      return (n * 25.4) / 72;
  }
}

/** Returns null if the page size is not known. */
export function pageGeometry(page: { size?: string; bleed?: string } | undefined): PageGeometry | null {
  const size = SIZES[(page?.size ?? DEFAULT_PAGE).toLowerCase()];
  if (!size) return null;
  const bleed = page?.bleed !== undefined ? lengthMm(page.bleed) : DEFAULT_BLEED_MM;
  if (bleed === null) return null;
  const [width, height] = size;
  return { width, height, bleed, column: width - 2 * CLASSIC_MARGIN_MM };
}

export const KNOWN_PAGE_SIZES = Object.keys(SIZES);
