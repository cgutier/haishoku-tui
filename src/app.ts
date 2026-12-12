import {
  type AppOptions,
  center,
  createTransition,
  defaultTheme,
  Dialog,
  drawBox,
  drawMatches,
  easeOut,
  type Frame,
  Input,
  inset,
  Listbox,
  paint,
  type Rect,
  scrollIntoView,
  split,
  Tabs,
  text,
  truncate,
  widthOf,
} from "tui";
import {
  COMBINATIONS,
  type Combination,
  contrastRatio,
  type ExportFormat,
  filterCombinations,
  filterPigments,
  formatExport,
  formatPigmentExport,
  getCombination,
  inkForBackground,
  parseHex,
  type Pigment,
  PIGMENTS,
  type RGB,
  rgbToHex,
  wcagRating,
} from "./data.ts";

export type FilterTab = "all" | "2" | "3" | "4" | "pigments";
export type ViewMode = "plate" | "preview";
export type PlateLayout = "equal" | "ratio" | "stacked";

export interface HaishokuAppOptions {
  onQuit?: () => void;
  initialTab?: FilterTab;
  initialQuery?: string;
  initialComboId?: number;
  initialPigmentId?: number;
  initialViewMode?: ViewMode;
  initialLayout?: PlateLayout;
  random?: () => number;
}

const FILTER_TABS = [
  { value: "all", label: "All" },
  { value: "2", label: "2c" },
  { value: "3", label: "3c" },
  { value: "4", label: "4c" },
  { value: "pigments", label: "Pigments" },
] as const;

const EXPORT_ITEMS: readonly { value: ExportFormat; label: string; hint: string }[] = [
  { value: "css", label: "CSS Custom Properties", hint: ":root { --wada-... }" },
  { value: "tailwind", label: "Tailwind v4 @theme", hint: "@theme { --color-wada-... }" },
  { value: "hex", label: "Hex List", hint: "#f9c1ce, #2a4b6c, ..." },
  { value: "json", label: "JSON Object", hint: "{ combination, colors: [...] }" },
];

const LAYOUT_ORDER: readonly PlateLayout[] = ["equal", "ratio", "stacked"];
const LAYOUT_LABELS: Record<PlateLayout, string> = {
  equal: "Equal",
  ratio: "60/30/10",
  stacked: "Stacked",
};

const APP_THEME = {
  ...defaultTheme,
  primary: { fg: "#d8a468" as const, bold: true },
  heading: { fg: "#f2ede4" as const, bold: true },
  border: { fg: "#57534e" as const },
  muted: { fg: "#8b857c" as const },
  highlight: { bg: "#2c2a26" as const, fg: "#faf6ee" as const, bold: true },
  selected: { fg: "#e5b87b" as const, bold: true },
  match: { fg: "#f5c26b" as const, bold: true, underline: true },
};

function makeColorSlot(initial: RGB) {
  return {
    r: createTransition(initial[0], { duration: 220, easing: easeOut }),
    g: createTransition(initial[1], { duration: 220, easing: easeOut }),
    b: createTransition(initial[2], { duration: 220, easing: easeOut }),
  };
}

export function createHaishokuApp(options: HaishokuAppOptions = {}): AppOptions {
  const { onQuit, random = Math.random } = options;

  let activeTab: FilterTab = options.initialTab ?? "all";
  let query = options.initialQuery ?? "";
  let selectedComboId =
    options.initialComboId !== undefined && getCombination(options.initialComboId)
      ? options.initialComboId
      : (COMBINATIONS[0]?.id ?? 1);
  let selectedPigmentId =
    options.initialPigmentId !== undefined && PIGMENTS[options.initialPigmentId]
      ? options.initialPigmentId
      : (PIGMENTS[0]?.id ?? 0);
  let filterByPigmentId: number | null = null;
  let viewMode: ViewMode = options.initialViewMode ?? "plate";
  let plateLayout: PlateLayout = options.initialLayout ?? "equal";
  let previewRotation = 0;
  let exportOpen = false;
  let exportFormat: ExportFormat = "css";
  let toastMessage = "";
  let toastUntil = 0;

  const initialCombo = getCombination(selectedComboId) ?? COMBINATIONS[0];
  const initialPigments = initialCombo?.pigments ?? [];
  const slots = [0, 1, 2, 3].map((i) => makeColorSlot(initialPigments[i]?.rgb ?? [40, 40, 40]));
  let animatedComboId = selectedComboId;

  function showToast(frame: Frame, message: string) {
    toastMessage = message;
    toastUntil = frame.time + 2600;
  }

  function getFilteredCombinations() {
    const count =
      activeTab === "2" || activeTab === "3" || activeTab === "4"
        ? (Number(activeTab) as 2 | 3 | 4)
        : undefined;
    return filterCombinations({
      query,
      count,
      pigmentId: filterByPigmentId,
    });
  }

  function getFilteredPigments() {
    return filterPigments(query);
  }

  function hasExportTarget(): boolean {
    if (activeTab === "pigments") {
      return getFilteredPigments().length > 0;
    }
    return getFilteredCombinations().length > 0;
  }

  function syncTransitions(combo: Combination) {
    if (combo.id === animatedComboId) return;
    animatedComboId = combo.id;
    previewRotation = 0;
    for (let i = 0; i < 4; i++) {
      const rgb =
        combo.pigments[i]?.rgb ?? combo.pigments[combo.pigments.length - 1]?.rgb ?? [36, 36, 36];
      slots[i].r.to(rgb[0]);
      slots[i].g.to(rgb[1]);
      slots[i].b.to(rgb[2]);
    }
  }

  function readAnimatedRgb(frame: Frame, index: number, fallback: RGB): RGB {
    const slot = slots[index];
    if (!slot) return fallback;
    return [slot.r.update(frame), slot.g.update(frame), slot.b.update(frame)];
  }

  function drawEmptyState(frame: Frame, rect: Rect, kind: "combinations" | "pigments") {
    if (rect.columns < 12 || rect.rows < 4) return;
    const midY = rect.y + Math.floor(rect.rows / 2) - 1;
    const heading = query.trim()
      ? `No ${kind} match "${query.trim()}"`
      : `No ${kind} available`;
    const hint = query.trim()
      ? "Press Esc to clear search, or try a pigment name, number (001-348), or #hex"
      : filterByPigmentId !== null
        ? "Press Esc to clear the active pigment filter"
        : "Try switching tabs with 1-5";

    text(
      frame,
      rect.x,
      midY,
      truncate(heading, rect.columns),
      { fg: "#faf6ee", bold: true },
      rect,
    );
    if (midY + 2 < rect.y + rect.rows) {
      text(frame, rect.x, midY + 2, truncate(hint, rect.columns), frame.theme.muted, rect);
    }
  }

  function drawPlateView(
    frame: Frame,
    rect: Rect,
    combo: Combination,
    distance: number | null,
  ) {
    if (rect.columns < 12 || rect.rows < 8) return;

    const [headerRect, swatchArea, detailsArea] = split(
      rect,
      "rows",
      [3, -1, Math.min(combo.count + 3, 8)],
      1,
    );

    // Header
    const title = `Combination ${combo.numberLabel}`;
    text(frame, headerRect.x, headerRect.y, title, { fg: "#faf6ee", bold: true }, headerRect);

    const metaParts = [`${combo.count} colors`];
    if (distance !== null) {
      metaParts.push(`ΔE ${distance.toFixed(1)} to ${query.trim()}`);
    }
    metaParts.push(`Layout: ${LAYOUT_LABELS[plateLayout]}`);
    const meta = metaParts.join("  ·  ");
    text(
      frame,
      headerRect.x,
      headerRect.y + 1,
      truncate(meta, headerRect.columns),
      frame.theme.muted,
      headerRect,
    );

    if (filterByPigmentId !== null) {
      const filterPigment = PIGMENTS[filterByPigmentId];
      if (filterPigment) {
        const badge = `Filtered by: ${filterPigment.name} (Esc to clear)`;
        text(
          frame,
          headerRect.x,
          headerRect.y + 2,
          truncate(badge, headerRect.columns),
          frame.theme.primary,
          headerRect,
        );
      }
    }

    // Swatch plate
    const count = combo.pigments.length;
    let swatchRects: Rect[];
    if (plateLayout === "stacked") {
      swatchRects = split(swatchArea, "rows", Array(count).fill(-1), 0);
    } else if (plateLayout === "ratio") {
      const weights =
        count === 2 ? [-6, -4] : count === 3 ? [-6, -3, -1] : [-5, -3, -1, -1];
      swatchRects = split(swatchArea, "columns", weights, 0);
    } else {
      swatchRects = split(swatchArea, "columns", Array(count).fill(-1), 0);
    }

    for (let i = 0; i < count; i++) {
      const pigment = combo.pigments[i];
      const cellRect = swatchRects[i];
      if (!cellRect || cellRect.columns <= 0 || cellRect.rows <= 0) continue;

      const animRgb = readAnimatedRgb(frame, i, pigment.rgb);
      const bgHex = rgbToHex(animRgb[0], animRgb[1], animRgb[2]);
      const fgHex = inkForBackground(animRgb);

      paint(frame, cellRect, { bg: bgHex, fg: fgHex });

      const inner = inset(cellRect, [cellRect.rows >= 4 ? 1 : 0, cellRect.columns >= 6 ? 1 : 0]);
      if (inner.columns >= 4 && inner.rows >= 1) {
        const nameLine = truncate(pigment.name, inner.columns);
        text(frame, inner.x, inner.y, nameLine, { bg: bgHex, fg: fgHex, bold: true }, inner);
        if (inner.rows >= 2) {
          text(
            frame,
            inner.x,
            inner.y + 1,
            truncate(pigment.hex.toUpperCase(), inner.columns),
            { bg: bgHex, fg: fgHex },
            inner,
          );
        }
        if (inner.rows >= 3 && inner.columns >= 14) {
          const [c, m, y, k] = pigment.cmyk;
          text(
            frame,
            inner.x,
            inner.y + 2,
            truncate(`CMYK ${c}/${m}/${y}/${k}`, inner.columns),
            { bg: bgHex, fg: fgHex, dim: true },
            inner,
          );
        }
      }
    }

    // Pigment Details Table
    if (detailsArea.rows >= 2) {
      text(
        frame,
        detailsArea.x,
        detailsArea.y,
        truncate(
          "PIGMENT".padEnd(21) +
            "HEX".padEnd(10) +
            "RGB".padEnd(14) +
            "CMYK".padEnd(13) +
            "COMBOS",
          detailsArea.columns,
        ),
        frame.theme.muted,
        detailsArea,
      );

      for (let i = 0; i < combo.pigments.length; i++) {
        const y = detailsArea.y + 1 + i;
        if (y >= detailsArea.y + detailsArea.rows) break;
        const p = combo.pigments[i];
        text(frame, detailsArea.x, y, "██", { fg: p.hex }, detailsArea);
        const nameStr = truncate(p.name, 17).padEnd(18);
        const hexStr = p.hex.toUpperCase().padEnd(10);
        const rgbStr = `${p.rgb[0]},${p.rgb[1]},${p.rgb[2]}`.padEnd(14);
        const cmykStr = `${p.cmyk[0]}/${p.cmyk[1]}/${p.cmyk[2]}/${p.cmyk[3]}`.padEnd(13);
        const combosStr = `${p.combinations.length}`;
        text(
          frame,
          detailsArea.x + 3,
          y,
          truncate(
            `${nameStr}${hexStr}${rgbStr}${cmykStr}${combosStr}`,
            Math.max(0, detailsArea.columns - 3),
          ),
          { fg: "#e7e2d9" },
          detailsArea,
        );
      }
    }
  }

  function drawPreviewView(frame: Frame, rect: Rect, combo: Combination) {
    if (rect.columns < 16 || rect.rows < 10) return;

    const count = combo.pigments.length;
    const rotated = combo.pigments.map(
      (_, idx) => combo.pigments[(idx + previewRotation) % count],
    );
    const bgPigment = rotated[0];
    const accentPigment = rotated[1] ?? rotated[0];
    const secondaryPigment = rotated[2] ?? accentPigment;
    const detailPigment = rotated[3] ?? secondaryPigment;

    const [headerRect, cardArea, matrixArea] = split(
      rect,
      "rows",
      [2, -1, Math.min((count * (count - 1)) / 2 + 2, 9)],
      1,
    );

    text(
      frame,
      headerRect.x,
      headerRect.y,
      `UI Preview & WCAG Contrast — ${combo.numberLabel}`,
      { fg: "#faf6ee", bold: true },
      headerRect,
    );
    text(
      frame,
      headerRect.x,
      headerRect.y + 1,
      truncate(
        `BG: ${bgPigment.name}  ·  Accent: ${accentPigment.name}  (press r to rotate roles)`,
        headerRect.columns,
      ),
      frame.theme.muted,
      headerRect,
    );

    // Live UI card painted with the active palette
    const bgHex = bgPigment.hex;
    const bgInk = inkForBackground(bgPigment.rgb);
    const accentInk = inkForBackground(accentPigment.rgb);
    const secInk = inkForBackground(secondaryPigment.rgb);

    paint(frame, cardArea, { bg: bgHex, fg: bgInk });
    const inner = inset(cardArea, [1, 2]);
    if (inner.rows >= 4 && inner.columns >= 16) {
      // Tag pill
      const pillText = ` ${detailPigment.name.toUpperCase()} `;
      text(
        frame,
        inner.x,
        inner.y,
        truncate(pillText, inner.columns),
        { bg: detailPigment.hex, fg: inkForBackground(detailPigment.rgb), bold: true },
        inner,
      );

      // Headline
      text(
        frame,
        inner.x,
        inner.y + 2,
        truncate("A Dictionary of Color Combinations", inner.columns),
        { bg: bgHex, fg: bgInk, bold: true },
        inner,
      );

      // Body copy
      if (inner.rows >= 5) {
        text(
          frame,
          inner.x,
          inner.y + 3,
          truncate("Sanzo Wada's Haishoku Soran (1933) pairs pigments by harmony.", inner.columns),
          { bg: bgHex, fg: bgInk },
          inner,
        );
      }

      // Buttons row
      if (inner.rows >= 7) {
        const primaryBtn = "  Apply Palette  ";
        text(
          frame,
          inner.x,
          inner.y + 5,
          primaryBtn,
          { bg: accentPigment.hex, fg: accentInk, bold: true },
          inner,
        );
        const btn2X = inner.x + widthOf(primaryBtn) + 2;
        if (btn2X + 12 < inner.x + inner.columns) {
          text(
            frame,
            btn2X,
            inner.y + 5,
            "  Secondary  ",
            { bg: secondaryPigment.hex, fg: secInk },
            inner,
          );
        }
      }
    }

    // WCAG Contrast Matrix
    if (matrixArea.rows >= 2) {
      text(frame, matrixArea.x, matrixArea.y, "PAIRWISE WCAG CONTRAST", frame.theme.muted, matrixArea);
      let row = 1;
      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const y = matrixArea.y + row;
          if (y >= matrixArea.y + matrixArea.rows) break;
          const a = combo.pigments[i];
          const b = combo.pigments[j];
          const ratio = contrastRatio(a.rgb, b.rgb);
          const rating = wcagRating(ratio);
          const ratingColor =
            rating === "AAA"
              ? "#6ee7b7"
              : rating === "AA"
                ? "#a3e635"
                : rating === "AA Large"
                  ? "#fbbf24"
                  : "#f87171";

          text(frame, matrixArea.x, y, "Aa", { fg: a.hex, bg: b.hex, bold: true }, matrixArea);
          text(frame, matrixArea.x + 3, y, "Aa", { fg: b.hex, bg: a.hex, bold: true }, matrixArea);

          const scoreStr = `${ratio.toFixed(2)}:1  ${rating}`;
          const labelAvail = Math.max(4, matrixArea.columns - 7 - scoreStr.length - 2);
          const pairLabel = truncate(`${a.name} / ${b.name}`, labelAvail);
          text(frame, matrixArea.x + 7, y, pairLabel, { fg: "#e7e2d9" }, matrixArea);

          const scoreX = Math.max(
            matrixArea.x + 7 + widthOf(pairLabel) + 2,
            matrixArea.x + matrixArea.columns - scoreStr.length,
          );
          if (scoreX + scoreStr.length <= matrixArea.x + matrixArea.columns) {
            text(
              frame,
              scoreX,
              y,
              scoreStr,
              { fg: ratingColor, bold: rating === "AAA" || rating === "AA" },
              matrixArea,
            );
          }
          row++;
        }
      }
    }
  }

  function drawPigmentSpotlight(frame: Frame, rect: Rect, pigment: Pigment, distance: number | null) {
    if (rect.columns < 12 || rect.rows < 8) return;
    const [headerRect, swatchRect, relatedRect] = split(rect, "rows", [2, -1, 8], 1);

    text(frame, headerRect.x, headerRect.y, pigment.name, { fg: "#faf6ee", bold: true }, headerRect);
    const metaParts = [
      pigment.hex.toUpperCase(),
      `RGB(${pigment.rgb.join(", ")})`,
      `CMYK(${pigment.cmyk.join("/")})`,
    ];
    if (distance !== null) {
      metaParts.push(`ΔE ${distance.toFixed(1)}`);
    }
    metaParts.push(`Enter: filter ${pigment.combinations.length} combos`);
    text(
      frame,
      headerRect.x,
      headerRect.y + 1,
      truncate(metaParts.join("  ·  "), headerRect.columns),
      frame.theme.muted,
      headerRect,
    );

    const ink = inkForBackground(pigment.rgb);
    paint(frame, swatchRect, { bg: pigment.hex, fg: ink });
    const inner = inset(swatchRect, [1, 2]);
    if (inner.rows >= 2 && inner.columns >= 10) {
      text(frame, inner.x, inner.y, pigment.name, { bg: pigment.hex, fg: ink, bold: true }, inner);
      text(frame, inner.x, inner.y + 1, pigment.hex.toUpperCase(), { bg: pigment.hex, fg: ink }, inner);
    }

    text(
      frame,
      relatedRect.x,
      relatedRect.y,
      `APPEARS IN ${pigment.combinations.length} COMBINATIONS (Enter to browse)`,
      frame.theme.muted,
      relatedRect,
    );
    const combos = pigment.combinations
      .map((id) => getCombination(id))
      .filter((c): c is Combination => c !== undefined);

    for (let i = 0; i < combos.length && i + 1 < relatedRect.rows; i++) {
      const c = combos[i];
      const y = relatedRect.y + 1 + i;
      let x = relatedRect.x;
      for (const p of c.pigments) {
        text(frame, x, y, "██", { fg: p.hex }, relatedRect);
        x += 2;
      }
      text(
        frame,
        x + 1,
        y,
        truncate(
          `${c.numberLabel}  ${c.pigments.map((p) => p.name).join(" · ")}`,
          Math.max(0, relatedRect.columns - (x - relatedRect.x) - 1),
        ),
        { fg: "#e7e2d9" },
        relatedRect,
      );
    }
  }

  return {
    theme: APP_THEME,
    mouse: true,
    keys: (key, frame) => {
      const inSearch = frame.focused === "search/field";
      if (exportOpen) return false;

      if (key.name === "escape") {
        if (inSearch) {
          frame.focused = "palettes/content";
          return true;
        }
        if (query.length > 0) {
          query = "";
          return true;
        }
        if (filterByPigmentId !== null) {
          filterByPigmentId = null;
          return true;
        }
        return false;
      }

      if (inSearch) {
        return false;
      }

      if (key.name === "char" && key.alone) {
        if (key.text === "q") {
          onQuit?.();
          return true;
        }
        if (key.text === "/") {
          frame.focused = "search/field";
          return true;
        }
        if (key.text === "j" || key.text === "k") {
          const delta = key.text === "j" ? 1 : -1;
          if (activeTab === "pigments") {
            const list = getFilteredPigments();
            if (list.length > 0) {
              const cur = Math.max(0, list.findIndex((p) => p.pigment.id === selectedPigmentId));
              selectedPigmentId = list[(cur + delta + list.length) % list.length].pigment.id;
            }
          } else {
            const list = getFilteredCombinations();
            if (list.length > 0) {
              const cur = Math.max(0, list.findIndex((c) => c.combo.id === selectedComboId));
              selectedComboId = list[(cur + delta + list.length) % list.length].combo.id;
            }
          }
          return true;
        }
        if (key.text === "v") {
          if (activeTab === "pigments") return false;
          viewMode = viewMode === "plate" ? "preview" : "plate";
          return true;
        }
        if (key.text === "l") {
          if (activeTab === "pigments" || viewMode !== "plate") return false;
          const nextIdx = (LAYOUT_ORDER.indexOf(plateLayout) + 1) % LAYOUT_ORDER.length;
          plateLayout = LAYOUT_ORDER[nextIdx];
          return true;
        }
        if (key.text === "r") {
          if (activeTab === "pigments" || viewMode !== "preview") return false;
          const count = getCombination(selectedComboId)?.count ?? 4;
          previewRotation = (previewRotation + 1) % Math.max(1, count);
          return true;
        }
        if (key.text === "s") {
          if (activeTab === "pigments") {
            const others = getFilteredPigments().filter((p) => p.pigment.id !== selectedPigmentId);
            if (others.length > 0) {
              selectedPigmentId = others[Math.floor(random() * others.length)].pigment.id;
            }
          } else {
            const others = getFilteredCombinations().filter((c) => c.combo.id !== selectedComboId);
            if (others.length > 0) {
              selectedComboId = others[Math.floor(random() * others.length)].combo.id;
            }
          }
          return true;
        }
        if (key.text === "e") {
          if (hasExportTarget()) {
            exportOpen = true;
          }
          return true;
        }
        if (key.text === "1") {
          activeTab = "all";
          return true;
        }
        if (key.text === "2") {
          activeTab = "2";
          return true;
        }
        if (key.text === "3") {
          activeTab = "3";
          return true;
        }
        if (key.text === "4") {
          activeTab = "4";
          return true;
        }
        if (key.text === "5") {
          activeTab = "pigments";
          return true;
        }
      }

      return false;
    },
    view: (frame) => {
      // Focus the main list on the very first frame so arrows work immediately
      if (!frame.focused) {
        frame.focused = "palettes/content";
      }

      const [topBar, body, footerBar] = split(frame.rect, "rows", [1, -1, 1]);

      // Top editorial masthead
      paint(frame, topBar, { bg: "#1c1b18", fg: "#faf6ee" });
      text(frame, topBar.x + 1, topBar.y, "HAISHOKU", { bg: "#1c1b18", fg: "#e5b87b", bold: true }, topBar);
      text(
        frame,
        topBar.x + 11,
        topBar.y,
        "A Dictionary of Color Combinations",
        { bg: "#1c1b18", fg: "#a8a29e" },
        topBar,
      );

      const filteredCombos = getFilteredCombinations();
      const filteredPigments = getFilteredPigments();

      const countText =
        activeTab === "pigments"
          ? `${filteredPigments.length} / ${PIGMENTS.length} pigments `
          : `${filteredCombos.length} / ${COMBINATIONS.length} combinations `;
      const countX = Math.max(topBar.x + 46, topBar.x + topBar.columns - countText.length);
      if (countX < topBar.x + topBar.columns) {
        text(frame, countX, topBar.y, countText, { bg: "#1c1b18", fg: "#8b857c" }, topBar);
      }

      // Main two-pane body
      const sidebarWidth = Math.min(38, Math.max(26, Math.floor(body.columns * 0.34)));
      const [leftPane, rightPane] = split(body, "columns", [sidebarWidth, -1], 1);

      // Left pane: Tabs + Search Input + Listbox
      const [tabsRect, searchBoxRect, listBoxRect] = split(leftPane, "rows", [1, 3, -1]);

      Tabs.Root(
        frame,
        {
          id: "filter-tabs",
          items: FILTER_TABS,
          value: activeTab,
          onValueChange: (val) => {
            activeTab = val as FilterTab;
          },
        },
        (root) => {
          Tabs.List(root, tabsRect);
        },
      );

      const searchInner = drawBox(frame.cells, searchBoxRect, {
        border: "rounded",
        title: parseHex(query) ? "Nearest #hex" : "Search (/ or #hex)",
        style: frame.styles.style(
          frame.focused === "search/field" ? frame.theme.primary : frame.theme.border,
        ),
        titleStyle: frame.styles.style(
          frame.focused === "search/field" ? frame.theme.primary : frame.theme.muted,
        ),
      });

      Input.Root(
        frame,
        {
          id: "search",
          value: query,
          placeholder: "e.g. Salvia, 042, #e63946",
          onValueChange: (next) => {
            query = next;
            if (parseHex(next) || /^#?\d{1,3}$/.test(next.trim())) {
              if (activeTab === "pigments") {
                const top = getFilteredPigments()[0];
                if (top) selectedPigmentId = top.pigment.id;
              } else {
                const top = getFilteredCombinations()[0];
                if (top) selectedComboId = top.combo.id;
              }
            }
          },
          onSubmit: () => {
            frame.focused = "palettes/content";
          },
        },
        (root) => {
          Input.Field(root, searchInner);
        },
      );

      const listInner = drawBox(frame.cells, listBoxRect, {
        border: "rounded",
        title: activeTab === "pigments" ? "Pigments" : "Combinations",
        style: frame.styles.style(
          frame.focused === "palettes/content" ? frame.theme.primary : frame.theme.border,
        ),
        titleStyle: frame.styles.style(frame.theme.heading),
      });

      let activeCombo: Combination | null = null;
      let activeDistance: number | null = null;
      let activePigment: Pigment | null = null;
      let activePigmentDistance: number | null = null;

      if (activeTab === "pigments") {
        const pigmentItems = filteredPigments.map(({ pigment }) => ({
          value: String(pigment.id),
          // Prefix with NUL so Listbox typeahead never intercepts single-key shortcuts
          // (custom Item renderer draws pigment.name directly).
          label: `\0${pigment.name}`,
        }));
        if (!filteredPigments.some((p) => p.pigment.id === selectedPigmentId) && filteredPigments[0]) {
          selectedPigmentId = filteredPigments[0].pigment.id;
        }
        const activeEntry =
          filteredPigments.find((p) => p.pigment.id === selectedPigmentId) ??
          filteredPigments[0] ??
          null;
        if (activeEntry) {
          activePigment = activeEntry.pigment;
          activePigmentDistance = activeEntry.distance;
        }

        Listbox.Root(
          frame,
          {
            id: "palettes",
            items: pigmentItems,
            highlighted: activePigment ? String(activePigment.id) : "",
            value: activePigment ? String(activePigment.id) : "",
            activation: "manual",
            onHighlight: (val) => {
              selectedPigmentId = Number(val);
            },
            onValueChange: (val) => {
              filterByPigmentId = Number(val);
              query = "";
              activeTab = "all";
              const firstMatch = COMBINATIONS.find((c) =>
                PIGMENTS[filterByPigmentId!]?.combinations.includes(c.id),
              );
              if (firstMatch) selectedComboId = firstMatch.id;
            },
          },
          (root) => {
            Listbox.Content(root, listInner, (content) => {
              const items = content.api.items();
              if (items.length === 0) {
                text(frame, listInner.x + 1, listInner.y, "No matching pigments", frame.theme.muted, listInner);
                return;
              }
              const at = content.api.current();
              const index = Math.max(0, items.findIndex((i) => i.value === at));
              const offset = scrollIntoView(content.state.offset, index, listInner.rows, items.length);
              content.state.offset = offset;

              for (let row = 0; row < listInner.rows && offset + row < items.length; row++) {
                const entry = filteredPigments[offset + row];
                const item = items[offset + row];
                const rowRect: Rect = {
                  x: listInner.x,
                  y: listInner.y + row,
                  columns: listInner.columns,
                  rows: 1,
                };
                Listbox.Item(
                  content,
                  rowRect,
                  (slot) => {
                    const isCurrent = slot.api.current() === slot.value;
                    if (isCurrent) {
                      paint(frame, rowRect, APP_THEME.highlight);
                    }
                    text(frame, rowRect.x + 1, rowRect.y, "██", { fg: entry.pigment.hex }, rowRect);
                    const countBadge =
                      entry.distance !== null
                        ? `ΔE ${entry.distance.toFixed(0)}`
                        : `(${entry.pigment.combinations.length})`;
                    const nameMax = Math.max(4, rowRect.columns - 5 - countBadge.length);
                    const labelStyle = isCurrent ? APP_THEME.highlight : { fg: "#e7e2d9" as const };
                    drawMatches(
                      frame,
                      rowRect.x + 4,
                      rowRect.y,
                      truncate(entry.pigment.name, nameMax),
                      query,
                      labelStyle,
                      rowRect,
                    );
                    const badgeX = rowRect.x + rowRect.columns - countBadge.length;
                    text(
                      frame,
                      badgeX,
                      rowRect.y,
                      countBadge,
                      isCurrent ? APP_THEME.highlight : frame.theme.muted,
                      rowRect,
                    );
                  },
                  item,
                );
              }
            });
          },
        );
      } else {
        const comboItems = filteredCombos.map(({ combo }) => ({
          value: String(combo.id),
          label: `\0${combo.numberLabel}`,
        }));
        if (!filteredCombos.some((c) => c.combo.id === selectedComboId) && filteredCombos[0]) {
          selectedComboId = filteredCombos[0].combo.id;
        }
        const activeEntry =
          filteredCombos.find((c) => c.combo.id === selectedComboId) ?? filteredCombos[0] ?? null;
        if (activeEntry) {
          activeCombo = activeEntry.combo;
          activeDistance = activeEntry.distance;
          syncTransitions(activeCombo);
        }

        Listbox.Root(
          frame,
          {
            id: "palettes",
            items: comboItems,
            highlighted: activeCombo ? String(activeCombo.id) : "",
            value: activeCombo ? String(activeCombo.id) : "",
            activation: "automatic",
            onHighlight: (val) => {
              selectedComboId = Number(val);
            },
            onValueChange: (val) => {
              selectedComboId = Number(val);
            },
          },
          (root) => {
            Listbox.Content(root, listInner, (content) => {
              const items = content.api.items();
              if (items.length === 0) {
                text(
                  frame,
                  listInner.x + 1,
                  listInner.y,
                  "No matching combinations",
                  frame.theme.muted,
                  listInner,
                );
                return;
              }
              const at = content.api.current();
              const index = Math.max(0, items.findIndex((i) => i.value === at));
              const offset = scrollIntoView(content.state.offset, index, listInner.rows, items.length);
              content.state.offset = offset;

              for (let row = 0; row < listInner.rows && offset + row < items.length; row++) {
                const entry = filteredCombos[offset + row];
                const item = items[offset + row];
                const rowRect: Rect = {
                  x: listInner.x,
                  y: listInner.y + row,
                  columns: listInner.columns,
                  rows: 1,
                };
                Listbox.Item(
                  content,
                  rowRect,
                  (slot) => {
                    const isCurrent = slot.api.current() === slot.value;
                    if (isCurrent) {
                      paint(frame, rowRect, APP_THEME.highlight);
                    }
                    const baseStyle = isCurrent ? APP_THEME.highlight : { fg: "#e7e2d9" as const };
                    const mutedStyle = isCurrent ? APP_THEME.highlight : frame.theme.muted;

                    // Combination number
                    text(frame, rowRect.x + 1, rowRect.y, entry.combo.numberLabel, mutedStyle, rowRect);

                    // Inline truecolor swatch chips (up to 4)
                    let chipX = rowRect.x + 6;
                    for (const p of entry.combo.pigments) {
                      text(frame, chipX, rowRect.y, "██", { fg: p.hex }, rowRect);
                      chipX += 2;
                    }
                    const textStart = rowRect.x + 15;
                    const avail = Math.max(0, rowRect.x + rowRect.columns - textStart);
                    if (avail > 0) {
                      const summary =
                        entry.distance !== null
                          ? `ΔE ${entry.distance.toFixed(1)} ${entry.combo.pigments[0]?.name ?? ""}`
                          : entry.combo.pigments.map((p) => p.name).join(" · ");
                      drawMatches(
                        frame,
                        textStart,
                        rowRect.y,
                        truncate(summary, avail),
                        query,
                        baseStyle,
                        rowRect,
                      );
                    }
                  },
                  item,
                );
              }
            });
          },
        );
      }

      // Right pane
      const rightInner = drawBox(frame.cells, rightPane, {
        border: "rounded",
        title:
          activeTab === "pigments"
            ? "Pigment Swatch"
            : viewMode === "plate"
              ? "Color Plate"
              : "Live Preview & Contrast",
        style: frame.styles.style(frame.theme.border),
        titleStyle: frame.styles.style(frame.theme.heading),
      });
      const paddedRight = inset(rightInner, [0, 1]);

      if (activeTab === "pigments") {
        if (activePigment) {
          drawPigmentSpotlight(frame, paddedRight, activePigment, activePigmentDistance);
        } else {
          drawEmptyState(frame, paddedRight, "pigments");
        }
      } else if (!activeCombo) {
        drawEmptyState(frame, paddedRight, "combinations");
      } else if (viewMode === "plate") {
        drawPlateView(frame, paddedRight, activeCombo, activeDistance);
      } else {
        drawPreviewView(frame, paddedRight, activeCombo);
      }

      // Export Dialog (supports both active combination and active pigment)
      const exportTargetLabel =
        activeTab === "pigments"
          ? activePigment?.name ?? null
          : activeCombo?.numberLabel ?? null;

      if (exportOpen && !exportTargetLabel) {
        exportOpen = false;
      }

      Dialog.Root(
        frame,
        {
          id: "export",
          open: exportOpen && exportTargetLabel !== null,
          title: `Export ${exportTargetLabel ?? ""}`,
          onOpenChange: (next) => {
            exportOpen = next;
            if (!next) {
              frame.focused = "palettes/content";
            }
          },
        },
        (dialogRoot) => {
          const dialogRect = center(
            frame.rect,
            Math.min(54, Math.max(30, frame.rect.columns - 6)),
            11,
          );
          Dialog.Content(dialogRoot, dialogRect, (dialogContent) => {
            const inner = inset(dialogContent.rect, [1, 1]);
            const [promptRow, listRect, hintRow] = split(inner, "rows", [1, -1, 1]);
            text(
              frame,
              promptRow.x,
              promptRow.y,
              "Choose a format to copy to clipboard:",
              frame.theme.muted,
              promptRow,
            );

            Listbox.Root(
              frame,
              {
                id: "export-formats",
                items: EXPORT_ITEMS.map((item) => ({
                  value: item.value,
                  label: `${item.label.padEnd(24)} ${item.hint}`,
                })),
                value: exportFormat,
                highlighted: exportFormat,
                activation: "manual",
                onHighlight: (val) => {
                  exportFormat = val as ExportFormat;
                },
                onValueChange: (val) => {
                  exportFormat = val as ExportFormat;
                  if (activeTab === "pigments" && activePigment) {
                    frame.copy(formatPigmentExport(activePigment, exportFormat));
                    exportOpen = false;
                    frame.focused = "palettes/content";
                    showToast(frame, `Copied ${exportFormat.toUpperCase()} for ${activePigment.name}`);
                  } else if (activeCombo) {
                    frame.copy(formatExport(activeCombo, exportFormat));
                    exportOpen = false;
                    frame.focused = "palettes/content";
                    showToast(
                      frame,
                      `Copied ${exportFormat.toUpperCase()} for ${activeCombo.numberLabel}`,
                    );
                  }
                },
              },
              (listRoot) => {
                Listbox.Content(listRoot, listRect);
              },
            );

            text(frame, hintRow.x, hintRow.y, "Enter copy  ·  Esc cancel", frame.theme.muted, hintRow);
          });
        },
      );

      // Footer bar (context-aware, fits in 80 columns)
      paint(frame, footerBar, { bg: "#1c1b18", fg: "#8b857c" });
      if (toastMessage && frame.time < toastUntil) {
        text(
          frame,
          footerBar.x + 1,
          footerBar.y,
          `✓ ${toastMessage}`,
          { bg: "#1c1b18", fg: "#6ee7b7", bold: true },
          footerBar,
        );
      } else {
        const hints =
          activeTab === "pigments"
            ? "↑↓/jk move  1-5 tabs  / find  Enter filter  s shuffle  e export  q quit"
            : viewMode === "preview"
              ? "↑↓/jk move  1-5 tabs  / find  v plate  r rotate  s shuffle  e export  q quit"
              : "↑↓/jk move  1-5 tabs  / find  v preview  l layout  s shuffle  e export  q quit";
        text(
          frame,
          footerBar.x + 1,
          footerBar.y,
          truncate(hints, Math.max(0, footerBar.columns - 2)),
          { bg: "#1c1b18", fg: "#8b857c" },
          footerBar,
        );
      }
    },
  };
}
