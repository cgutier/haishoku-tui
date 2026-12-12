import rawColors from "dictionary-of-colour-combinations/colors.json" with { type: "json" };

export type RGB = readonly [number, number, number];
export type CMYK = readonly [number, number, number, number];
export type LAB = readonly [number, number, number];

export interface Pigment {
  id: number;
  name: string;
  hex: `#${string}`;
  rgb: RGB;
  cmyk: CMYK;
  lab: LAB;
  swatch: number;
  combinations: readonly number[];
}

export interface Combination {
  id: number;
  numberLabel: string;
  pigments: readonly Pigment[];
  count: number;
  searchText: string;
}

export interface ScoredCombination {
  combo: Combination;
  distance: number | null;
}

export interface ScoredPigment {
  pigment: Pigment;
  distance: number | null;
}

interface RawColor {
  name: string;
  combinations: number[];
  swatch: number;
  cmyk: number[];
  lab: number[];
  rgb: number[];
  hex: string;
}

export function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex(r: number, g: number, b: number): `#${string}` {
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Parse a #hex color (#rrggbb or #rgb). Requires a leading `#` so bare numbers
 * like `042` or words starting with hex letters like `Dee` aren't treated as hex.
 * Also excludes `#001`–`#348` (3-digit combination labels) so searching `#042`
 * finds Combination #042 instead of #004422.
 */
export function parseHex(input: string): RGB | null {
  const trimmed = input.trim();
  const match = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(trimmed);
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3) {
    if (/^\d{3}$/.test(hex)) {
      const asComboId = Number.parseInt(hex, 10);
      if (asComboId >= 1 && asComboId <= COMBINATIONS.length) {
        return null;
      }
    }
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }
  const n = Number.parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Convert sRGB (0–255) to CIE L*a*b* using the D65 reference illuminant.
 * Both pigment Lab values and user #hex queries use this conversion so ΔE
 * distances are measured in the exact same color space (exact match = 0.0).
 */
export function rgbToLab([r, g, b]: RGB): LAB {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);

  // sRGB -> XYZ (D65)
  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  const y = (lr * 0.2126729 + lg * 0.7151522 + lb * 0.072175) / 1.0;
  const z = (lr * 0.0193339 + lg * 0.119192 + lb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: LAB, b: LAB): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function relativeLuminance([r, g, b]: RGB): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function wcagRating(ratio: number): "AAA" | "AA" | "AA Large" | "Fail" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA Large";
  return "Fail";
}

export function inkForBackground(bg: RGB): `#${string}` {
  const darkInk: RGB = [20, 19, 17];
  const lightInk: RGB = [248, 246, 240];
  return contrastRatio(bg, darkInk) >= contrastRatio(bg, lightInk) ? "#141311" : "#f8f6f0";
}

export const PIGMENTS: readonly Pigment[] = (rawColors as RawColor[]).map((c, index) => {
  const rgb: RGB = [c.rgb[0] ?? 0, c.rgb[1] ?? 0, c.rgb[2] ?? 0];
  return {
    id: index,
    name: c.name,
    hex: c.hex.toLowerCase() as `#${string}`,
    rgb,
    cmyk: [c.cmyk[0] ?? 0, c.cmyk[1] ?? 0, c.cmyk[2] ?? 0, c.cmyk[3] ?? 0],
    lab: rgbToLab(rgb),
    swatch: c.swatch,
    combinations: c.combinations,
  };
});

const comboMap = new Map<number, Pigment[]>();
for (const pigment of PIGMENTS) {
  for (const comboId of pigment.combinations) {
    let list = comboMap.get(comboId);
    if (!list) {
      list = [];
      comboMap.set(comboId, list);
    }
    list.push(pigment);
  }
}

export const COMBINATIONS: readonly Combination[] = Array.from(comboMap.entries())
  .sort((a, b) => a[0] - b[0])
  .map(([id, pigments]) => {
    const numberLabel = `#${String(id).padStart(3, "0")}`;
    const names = pigments.map((p) => p.name).join(" · ");
    const hexes = pigments.map((p) => p.hex).join(" ");
    return {
      id,
      numberLabel,
      pigments,
      count: pigments.length,
      searchText: `${numberLabel} ${id} ${names} ${hexes}`,
    };
  });

const comboById = new Map<number, Combination>(COMBINATIONS.map((c) => [c.id, c]));

export function getCombination(id: number): Combination | undefined {
  return comboById.get(id);
}

export function filterCombinations(options: {
  query?: string;
  count?: 2 | 3 | 4;
  pigmentId?: number | null;
}): ScoredCombination[] {
  const trimmed = (options.query ?? "").trim();
  const hexRgb = parseHex(trimmed);
  const hexLab = hexRgb ? rgbToLab(hexRgb) : null;

  let pool: readonly Combination[] = COMBINATIONS;

  if (options.pigmentId !== undefined && options.pigmentId !== null) {
    const pigment = PIGMENTS[options.pigmentId];
    if (pigment) {
      const set = new Set(pigment.combinations);
      pool = pool.filter((c) => set.has(c.id));
    }
  }

  if (options.count !== undefined) {
    pool = pool.filter((c) => c.count === options.count);
  }

  if (hexLab) {
    return pool
      .map((combo): ScoredCombination => {
        let best = Number.POSITIVE_INFINITY;
        for (const p of combo.pigments) {
          const d = deltaE(hexLab, p.lab);
          if (d < best) best = d;
        }
        return { combo, distance: best };
      })
      .sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999));
  }

  if (trimmed.length > 0) {
    const numMatch = /^#?(\d{1,3})$/.exec(trimmed);
    if (numMatch) {
      const digits = numMatch[1];
      const exactId = Number.parseInt(digits, 10);
      const exact = pool.filter((c) => c.id === exactId);
      const prefix = pool.filter(
        (c) =>
          c.id !== exactId &&
          (String(c.id).startsWith(digits) || c.numberLabel.slice(1).includes(digits)),
      );
      pool = [...exact, ...prefix];
    } else {
      const lower = trimmed.toLowerCase();
      pool = pool.filter((c) => c.searchText.toLowerCase().includes(lower));
    }
  }

  return pool.map((combo): ScoredCombination => ({ combo, distance: null }));
}

export function filterPigments(query: string): ScoredPigment[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return PIGMENTS.map((pigment): ScoredPigment => ({ pigment, distance: null }));
  }

  const hexRgb = parseHex(trimmed);
  if (hexRgb) {
    const targetLab = rgbToLab(hexRgb);
    return PIGMENTS.map(
      (pigment): ScoredPigment => ({
        pigment,
        distance: deltaE(targetLab, pigment.lab),
      }),
    ).sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999));
  }

  const lower = trimmed.toLowerCase();
  return PIGMENTS.filter(
    (p) => p.name.toLowerCase().includes(lower) || p.hex.toLowerCase().includes(lower),
  ).map((pigment): ScoredPigment => ({ pigment, distance: null }));
}

export type ExportFormat = "css" | "tailwind" | "hex" | "json";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["css", "tailwind", "hex", "json"];

export function isExportFormat(value: string): value is ExportFormat {
  return value === "css" || value === "tailwind" || value === "hex" || value === "json";
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function formatExport(
  combo: Combination,
  format: ExportFormat,
  distance?: number | null,
): string {
  switch (format) {
    case "css": {
      const lines = combo.pigments.map(
        (p, i) => `  --wada-${i + 1}-${slugify(p.name)}: ${p.hex}; /* ${p.name} */`,
      );
      return `/* Sanzo Wada — Combination ${combo.numberLabel} */\n:root {\n${lines.join("\n")}\n}`;
    }
    case "tailwind": {
      const lines = combo.pigments.map(
        (p) => `  --color-wada-${slugify(p.name)}: ${p.hex};`,
      );
      return `/* Sanzo Wada — Combination ${combo.numberLabel} */\n@theme {\n${lines.join("\n")}\n}`;
    }
    case "hex":
      return combo.pigments.map((p) => p.hex).join(", ");
    case "json":
      return JSON.stringify(
        {
          combination: combo.id,
          colors: combo.pigments.map((p) => ({
            name: p.name,
            hex: p.hex,
            rgb: p.rgb,
            cmyk: p.cmyk,
          })),
          ...(distance !== undefined && distance !== null
            ? { deltaE: Number(distance.toFixed(2)) }
            : {}),
        },
        null,
        2,
      );
  }
}

export function formatPigmentExport(
  pigment: Pigment,
  format: ExportFormat,
  distance?: number | null,
): string {
  switch (format) {
    case "css":
      return `/* Sanzo Wada — ${pigment.name} */\n:root {\n  --wada-${slugify(pigment.name)}: ${pigment.hex};\n}`;
    case "tailwind":
      return `/* Sanzo Wada — ${pigment.name} */\n@theme {\n  --color-wada-${slugify(pigment.name)}: ${pigment.hex};\n}`;
    case "hex":
      return pigment.hex;
    case "json":
      return JSON.stringify(
        {
          name: pigment.name,
          hex: pigment.hex,
          rgb: pigment.rgb,
          cmyk: pigment.cmyk,
          combinations: pigment.combinations,
          ...(distance !== undefined && distance !== null
            ? { deltaE: Number(distance.toFixed(2)) }
            : {}),
        },
        null,
        2,
      );
  }
}
