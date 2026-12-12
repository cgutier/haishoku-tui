import { VERSION } from "./version.ts";
import {
  type FilterTab,
  type HaishokuAppOptions,
  type PlateLayout,
  type ViewMode,
} from "./app.ts";
import {
  COMBINATIONS,
  type Combination,
  EXPORT_FORMATS,
  type ExportFormat,
  filterCombinations,
  filterPigments,
  formatExport,
  formatPigmentExport,
  getCombination,
  isExportFormat,
  parseHex,
  type Pigment,
  PIGMENTS,
} from "./data.ts";

export { VERSION };

export interface ParsedCli {
  help: boolean;
  version: boolean;
  list: boolean;
  random: boolean;
  pigments: boolean;
  preview: boolean;
  noColor: boolean;
  format?: ExportFormat;
  colors?: 2 | 3 | 4;
  layout?: PlateLayout;
  limit?: number;
  comboId?: number;
  query?: string;
}

export type CliAction =
  | { kind: "print"; stdout: string; exitCode: number }
  | { kind: "error"; stderr: string; exitCode: number }
  | { kind: "tui"; appOptions: Omit<HaishokuAppOptions, "onQuit"> };

export interface ResolveEnv {
  isTTY: boolean;
  noColorEnv?: boolean;
  random?: () => number;
}

export function helpText(): string {
  return `haishoku ${VERSION} — Sanzo Wada's A Dictionary of Color Combinations in your terminal

Usage:
  haishoku [query | id | #hex] [options]

Examples:
  haishoku                         Launch interactive TUI
  haishoku 42                      Open on Combination #042
  haishoku #e63946                 Find combinations nearest to #e63946
  haishoku Salvia Blue             Search by pigment name
  haishoku --random                Jump to a random combination
  haishoku 42 -f css               Print CSS custom properties to stdout
  haishoku #e63946 -f json         Print nearest combination as JSON
  haishoku --list -c 3             List all 3-color combinations
  haishoku --list -c 3 -f json     List 3-color combinations as JSON
  haishoku --list --pigments       List all 159 pigments

Options:
  -f, --format <fmt>     Print export to stdout (${EXPORT_FORMATS.join(", ")})
  -c, --colors <2|3|4>   Filter combinations by color count
  -p, --pigments         Browse or list the 159 pigments index
  -r, --random           Select random combination(s) (or pigment(s) with -p)
  -l, --list             Print matching combinations (or pigments) to stdout
      --preview          Start TUI in UI preview & WCAG contrast mode
      --layout <mode>    Plate layout: equal, ratio, stacked
      --limit <n>        Limit rows printed by --list
      --no-color         Disable ANSI color swatches in stdout output
  -v, --version          Print version
  -h, --help             Print this help message

Notes:
  Pass --format or --list for non-interactive scripting. When piped or under
  TERM=dumb, prints plain text to stdout. Respects NO_COLOR.
`;
}

export function parseCliArgs(
  argv: readonly string[],
): { ok: true; value: ParsedCli } | { ok: false; error: string } {
  const parsed: ParsedCli = {
    help: false,
    version: false,
    list: false,
    random: false,
    pigments: false,
    preview: false,
    noColor: false,
  };

  const positionals: string[] = [];
  let afterDoubleDash = false;

  const takeValue = (flag: string, inline: string | undefined, idx: number): { val: string; nextIdx: number } | { err: string } => {
    if (inline !== undefined) return { val: inline, nextIdx: idx };
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith("-")) {
      return { err: `Option ${flag} requires a value.` };
    }
    return { val: next, nextIdx: idx + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];

    if (afterDoubleDash) {
      positionals.push(raw);
      continue;
    }

    if (raw === "--") {
      afterDoubleDash = true;
      continue;
    }

    if (!raw.startsWith("-") || raw === "-") {
      positionals.push(raw);
      continue;
    }

    // Handle --flag=value
    let flag = raw;
    let inlineVal: string | undefined;
    if (raw.startsWith("--")) {
      const eq = raw.indexOf("=");
      if (eq !== -1) {
        flag = raw.slice(0, eq);
        inlineVal = raw.slice(eq + 1);
      }
    }

    switch (flag) {
      case "-h":
      case "--help":
        parsed.help = true;
        break;
      case "-v":
      case "--version":
        parsed.version = true;
        break;
      case "-l":
      case "--list":
        parsed.list = true;
        break;
      case "-r":
      case "--random":
        parsed.random = true;
        break;
      case "-p":
      case "--pigments":
        parsed.pigments = true;
        break;
      case "--preview":
        parsed.preview = true;
        break;
      case "--no-color":
        parsed.noColor = true;
        break;
      case "-f":
      case "--format": {
        const res = takeValue(flag, inlineVal, i);
        if ("err" in res) return { ok: false, error: res.err };
        i = res.nextIdx;
        const fmt = res.val.toLowerCase();
        if (!isExportFormat(fmt)) {
          return {
            ok: false,
            error: `Invalid format "${res.val}". Expected one of: ${EXPORT_FORMATS.join(", ")}.`,
          };
        }
        parsed.format = fmt;
        break;
      }
      case "-c":
      case "--colors": {
        const res = takeValue(flag, inlineVal, i);
        if ("err" in res) return { ok: false, error: res.err };
        i = res.nextIdx;
        if (res.val !== "2" && res.val !== "3" && res.val !== "4") {
          return {
            ok: false,
            error: `Invalid color count "${res.val}". Expected 2, 3, or 4.`,
          };
        }
        parsed.colors = Number(res.val) as 2 | 3 | 4;
        break;
      }
      case "--layout": {
        const res = takeValue(flag, inlineVal, i);
        if ("err" in res) return { ok: false, error: res.err };
        i = res.nextIdx;
        const mode = res.val.toLowerCase();
        if (mode !== "equal" && mode !== "ratio" && mode !== "stacked") {
          return {
            ok: false,
            error: `Invalid layout "${res.val}". Expected equal, ratio, or stacked.`,
          };
        }
        parsed.layout = mode;
        break;
      }
      case "--limit": {
        const res = takeValue(flag, inlineVal, i);
        if ("err" in res) return { ok: false, error: res.err };
        i = res.nextIdx;
        if (!/^\d+$/.test(res.val) || Number(res.val) < 1) {
          return {
            ok: false,
            error: `Invalid limit "${res.val}". Expected a positive integer.`,
          };
        }
        parsed.limit = Number(res.val);
        break;
      }
      default:
        return {
          ok: false,
          error: `Unknown option "${raw}". Run "haishoku --help" for usage.`,
        };
    }
  }

  if (positionals.length > 0) {
    const joined = positionals.join(" ").trim();
    if (/^\d+$/.test(joined)) {
      const id = Number.parseInt(joined, 10);
      if (id < 1 || id > COMBINATIONS.length) {
        return {
          ok: false,
          error: `Combination #${id} not found (valid range: 1-${COMBINATIONS.length}).`,
        };
      }
      parsed.comboId = id;
    } else {
      parsed.query = joined;
    }
  }

  if (parsed.comboId !== undefined && parsed.pigments) {
    return {
      ok: false,
      error: "Cannot combine a combination number with --pigments.",
    };
  }

  if (parsed.comboId !== undefined && parsed.random) {
    return {
      ok: false,
      error: "Cannot combine a specific combination number with --random.",
    };
  }

  if (parsed.comboId !== undefined && parsed.colors !== undefined) {
    return {
      ok: false,
      error: "Cannot combine a specific combination number with --colors.",
    };
  }

  if (parsed.pigments && parsed.colors !== undefined) {
    return {
      ok: false,
      error: "Cannot combine --pigments with --colors.",
    };
  }

  return { ok: true, value: parsed };
}

function ansiSwatch(pigment: Pigment, color: boolean): string {
  if (!color) return "";
  const [r, g, b] = pigment.rgb;
  return `\x1b[38;2;${r};${g};${b}m██\x1b[0m`;
}

function formatCombinationLine(combo: Combination, distance: number | null, color: boolean): string {
  const swatches = color ? `${combo.pigments.map((p) => ansiSwatch(p, true)).join("")}  ` : "";
  const hexes = combo.pigments.map((p) => p.hex).join(" ");
  const names = combo.pigments.map((p) => p.name).join(" · ");
  const delta = distance !== null ? `  (ΔE ${distance.toFixed(1)})` : "";
  return `${combo.numberLabel}  ${swatches}${names}  [${hexes}]${delta}`;
}

function formatPigmentLine(pigment: Pigment, distance: number | null, color: boolean): string {
  const swatch = color ? `${ansiSwatch(pigment, true)} ` : "";
  const delta = distance !== null ? `  ΔE ${distance.toFixed(1)}` : "";
  return `${swatch}${pigment.name.padEnd(28)} ${pigment.hex}  RGB(${pigment.rgb.join(", ")})  CMYK(${pigment.cmyk.join("/")})  ${pigment.combinations.length} combos${delta}`;
}

function formatCombinationSummary(combo: Combination, distance: number | null, color: boolean): string {
  const header =
    distance !== null
      ? `Combination ${combo.numberLabel} (${combo.count} colors, ΔE ${distance.toFixed(1)})`
      : `Combination ${combo.numberLabel} (${combo.count} colors)`;
  const lines = combo.pigments.map((p) => {
    const swatch = color ? `${ansiSwatch(p, true)} ` : "";
    return `  ${swatch}${p.name.padEnd(26)} ${p.hex}  rgb(${p.rgb.join(", ")})  cmyk(${p.cmyk.join(", ")})`;
  });
  return `${header}\n${lines.join("\n")}\n`;
}

function shuffleArray<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function resolveCliAction(argv: readonly string[], env: ResolveEnv): CliAction {
  const result = parseCliArgs(argv);
  if (!result.ok) {
    return { kind: "error", stderr: `haishoku: ${result.error}\n`, exitCode: 2 };
  }

  const opts = result.value;
  const random = env.random ?? Math.random;
  const useColor = env.isTTY && !opts.noColor && !env.noColorEnv;

  if (opts.help) {
    return { kind: "print", stdout: helpText(), exitCode: 0 };
  }

  if (opts.version) {
    return { kind: "print", stdout: `${VERSION}\n`, exitCode: 0 };
  }

  // --list mode: print filtered pigments or combinations
  if (opts.list) {
    if (opts.pigments) {
      let rows = filterPigments(opts.query ?? "");
      if (opts.random) rows = shuffleArray(rows, random);
      if (opts.limit !== undefined) rows = rows.slice(0, opts.limit);
      if (opts.format === "json") {
        const data = rows.map(({ pigment, distance }) => ({
          name: pigment.name,
          hex: pigment.hex,
          rgb: pigment.rgb,
          cmyk: pigment.cmyk,
          combinations: pigment.combinations,
          ...(distance !== null ? { deltaE: Number(distance.toFixed(2)) } : {}),
        }));
        return { kind: "print", stdout: `${JSON.stringify(data, null, 2)}\n`, exitCode: 0 };
      }
      if (opts.format === "hex") {
        const out = rows.map((r) => r.pigment.hex).join("\n");
        return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
      }
      if (opts.format === "css" || opts.format === "tailwind") {
        const fmt = opts.format;
        const out = rows.map((r) => formatPigmentExport(r.pigment, fmt)).join("\n\n");
        return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
      }
      const out = rows.map((r) => formatPigmentLine(r.pigment, r.distance, useColor)).join("\n");
      return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
    }

    let rows = filterCombinations({ query: opts.query, count: opts.colors });
    if (opts.comboId !== undefined) {
      rows = rows.filter((r) => r.combo.id === opts.comboId);
    }
    if (opts.random) rows = shuffleArray(rows, random);
    if (opts.limit !== undefined) rows = rows.slice(0, opts.limit);

    if (opts.format === "json") {
      const data = rows.map(({ combo, distance }) => ({
        combination: combo.id,
        colors: combo.pigments.map((p) => ({
          name: p.name,
          hex: p.hex,
          rgb: p.rgb,
          cmyk: p.cmyk,
        })),
        ...(distance !== null ? { deltaE: Number(distance.toFixed(2)) } : {}),
      }));
      return { kind: "print", stdout: `${JSON.stringify(data, null, 2)}\n`, exitCode: 0 };
    }
    if (opts.format === "hex") {
      const out = rows
        .map((r) => `${r.combo.numberLabel} ${r.combo.pigments.map((p) => p.hex).join(", ")}`)
        .join("\n");
      return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
    }
    if (opts.format === "css" || opts.format === "tailwind") {
      const fmt = opts.format;
      const out = rows.map((r) => formatExport(r.combo, fmt)).join("\n\n");
      return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
    }

    const out = rows.map((r) => formatCombinationLine(r.combo, r.distance, useColor)).join("\n");
    return { kind: "print", stdout: out ? `${out}\n` : "", exitCode: 0 };
  }

  // Non-interactive export (--format) or piped stdout with an explicit target
  const hasExplicitTarget =
    opts.comboId !== undefined ||
    opts.query !== undefined ||
    opts.random ||
    opts.colors !== undefined ||
    opts.pigments;

  if (opts.format !== undefined || (!env.isTTY && hasExplicitTarget)) {
    if (opts.pigments) {
      const matches = filterPigments(opts.query ?? "");
      if (matches.length === 0) {
        return {
          kind: "error",
          stderr: `haishoku: no pigments match "${opts.query ?? ""}".\n`,
          exitCode: 1,
        };
      }
      const chosen = opts.random
        ? matches[Math.floor(random() * matches.length)]
        : matches[0];
      if (opts.format !== undefined) {
        return {
          kind: "print",
          stdout: `${formatPigmentExport(chosen.pigment, opts.format, chosen.distance)}\n`,
          exitCode: 0,
        };
      }
      return {
        kind: "print",
        stdout: `${formatPigmentLine(chosen.pigment, chosen.distance, useColor)}\n`,
        exitCode: 0,
      };
    }

    let chosenCombo: Combination | undefined;
    let chosenDistance: number | null = null;

    if (opts.comboId !== undefined) {
      chosenCombo = getCombination(opts.comboId);
    } else {
      const matches = filterCombinations({ query: opts.query, count: opts.colors });
      if (matches.length === 0) {
        return {
          kind: "error",
          stderr: `haishoku: no combinations match "${opts.query ?? ""}".\n`,
          exitCode: 1,
        };
      }
      const entry = opts.random
        ? matches[Math.floor(random() * matches.length)]
        : matches[0];
      chosenCombo = entry.combo;
      chosenDistance = entry.distance;
    }

    if (!chosenCombo) {
      return { kind: "error", stderr: "haishoku: combination not found.\n", exitCode: 1 };
    }

    if (opts.format !== undefined) {
      return {
        kind: "print",
        stdout: `${formatExport(chosenCombo, opts.format, chosenDistance)}\n`,
        exitCode: 0,
      };
    }

    return {
      kind: "print",
      stdout: formatCombinationSummary(chosenCombo, chosenDistance, useColor),
      exitCode: 0,
    };
  }

  // Non-TTY without any query or export flags
  if (!env.isTTY) {
    return {
      kind: "error",
      stderr:
        "haishoku: interactive TUI requires a terminal (TTY). Pass a combination ID, #hex, --list, or --format to print to stdout.\n",
      exitCode: 2,
    };
  }

  // Launch interactive TUI with resolved initial state
  let initialTab: FilterTab = "all";
  if (opts.pigments) {
    initialTab = "pigments";
  } else if (opts.colors !== undefined) {
    initialTab = String(opts.colors) as FilterTab;
  }

  let initialComboId = opts.comboId;
  let initialPigmentId: number | undefined;

  if (opts.random) {
    if (initialTab === "pigments") {
      const matches = filterPigments(opts.query ?? "");
      if (matches.length > 0) {
        initialPigmentId = matches[Math.floor(random() * matches.length)].pigment.id;
      }
    } else {
      const matches = filterCombinations({ query: opts.query, count: opts.colors });
      if (matches.length > 0) {
        initialComboId = matches[Math.floor(random() * matches.length)].combo.id;
      }
    }
  } else if (opts.query && parseHex(opts.query)) {
    if (initialTab === "pigments") {
      const matches = filterPigments(opts.query);
      if (matches[0]) {
        initialPigmentId = matches[0].pigment.id;
      }
    } else if (initialComboId === undefined) {
      const matches = filterCombinations({ query: opts.query, count: opts.colors });
      if (matches[0]) {
        initialComboId = matches[0].combo.id;
      }
    }
  }

  const initialViewMode: ViewMode = opts.preview ? "preview" : "plate";

  return {
    kind: "tui",
    appOptions: {
      initialTab,
      initialQuery: opts.query,
      initialComboId,
      initialPigmentId,
      initialViewMode,
      initialLayout: opts.layout,
    },
  };
}
