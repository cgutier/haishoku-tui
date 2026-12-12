import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createTestApp } from "tui";
import { createHaishokuApp } from "./app.ts";
import { COMBINATIONS, filterCombinations, filterPigments, parseHex, PIGMENTS } from "./data.ts";
import { VERSION } from "./version.ts";

describe("Haishoku data & TUI", () => {
  it("keeps VERSION in sync with package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.equal(VERSION, pkg.version);
  });

  it("loads all 159 Sanzo Wada pigments and 348 combinations", () => {
    assert.equal(PIGMENTS.length, 159);
    assert.equal(COMBINATIONS.length, 348);
  });

  it("computes ΔE = 0.0 for an exact pigment #hex match (consistent D65 Lab)", () => {
    const target = PIGMENTS[10];
    const pigmentMatches = filterPigments(target.hex);
    assert.equal(pigmentMatches[0].pigment.hex, target.hex);
    assert.equal(pigmentMatches[0].distance, 0);

    const comboMatches = filterCombinations({ query: target.hex });
    assert.equal(comboMatches[0].distance, 0);
    assert.ok(comboMatches[0].combo.pigments.some((p) => p.hex === target.hex));
  });

  it("renders masthead and initial combination #001", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    const text = app.screen().join("\n");
    assert.match(text, /HAISHOKU/);
    assert.match(text, /A Dictionary of Color Combinations/);
    assert.match(text, /Combination #001/);
  });

  it("supports initial CLI launch options (comboId, preview mode, layout)", () => {
    const app = createTestApp({
      ...createHaishokuApp({ initialComboId: 42, initialViewMode: "preview" }),
      columns: 120,
      rows: 32,
    });
    const text = app.screen().join("\n");
    assert.match(text, /UI Preview & WCAG Contrast — #042/);
    assert.match(text, /Yellow Ocher/);
  });

  it("navigates combinations with arrow keys and animates transitions", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("down");
    app.advance(250);
    const text = app.screen().join("\n");
    assert.match(text, /Combination #002/);
  });

  it("filters by color count tabs (2c, 3c, 4c)", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("4");
    const text = app.screen().join("\n");
    assert.match(text, /4 colors/);
  });

  it("supports pigment name search and #hex perceptual matching", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("/");
    app.type("Hermosa");
    app.press("enter");
    const text = app.screen().join("\n");
    assert.match(text, /Hermosa Pink/);

    app.press("escape");
    app.press("/");
    app.type("#e63946");
    app.press("enter");
    const hexText = app.screen().join("\n");
    assert.match(hexText, /ΔE/);
    assert.match(hexText, /Nearest #hex/);
    // Selection should snap to the #1 closest palette, not stay on #001
    assert.doesNotMatch(hexText, /Combination #001/);
  });

  it("renders an empty state on the right pane and disables export when search has no matches", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("/");
    app.type("zzzznotacolor");
    app.press("enter");
    const text = app.screen().join("\n");
    assert.match(text, /No matching combinations/);
    assert.match(text, /No combinations match "zzzznotacolor"/);
    assert.doesNotMatch(text, /Combination #001/);

    // Pressing 'e' should not open an export dialog for a nonexistent combination
    app.press("e");
    assert.doesNotMatch(app.screen().join("\n"), /Choose a format to copy/);
  });

  it("toggles UI preview with WCAG contrast ratios", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("v");
    const text = app.screen().join("\n");
    assert.match(text, /UI Preview & WCAG Contrast/);
    assert.match(text, /PAIRWISE WCAG CONTRAST/);
  });

  it("opens export dialog and copies CSS custom properties for combinations", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("e");
    const dialogScreen = app.screen().join("\n");
    assert.match(dialogScreen, /Export #001/);

    app.press("enter");
    const copied = app.copied();
    assert.equal(copied.length, 1);
    assert.match(copied[0], /--wada-1-/);
    assert.match(copied[0], /:root \{/);
  });

  it("browses pigments tab, exports selected pigment, and cross-references combinations on Enter", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("5");
    const pigmentScreen = app.screen().join("\n");
    assert.match(pigmentScreen, /Pigment Swatch/);
    assert.match(pigmentScreen, /Hermosa Pink/);

    // Export the active pigment rather than Combination #001
    app.press("e");
    assert.match(app.screen().join("\n"), /Export Hermosa Pink/);
    app.press("enter");
    const copied = app.copied();
    assert.equal(copied.length, 1);
    assert.match(copied[0], /Sanzo Wada — Hermosa Pink/);
    assert.match(copied[0], /--wada-hermosa-pink:/);

    app.press("enter");
    const filteredScreen = app.screen().join("\n");
    assert.match(filteredScreen, /Filtered by: Hermosa Pink/);
  });

  it("shuffles to another combination with s and never repeats the current item", () => {
    const app = createTestApp({
      ...createHaishokuApp({ random: () => 0 }),
      columns: 120,
      rows: 32,
    });
    app.press("s");
    app.advance(250);
    const text = app.screen().join("\n");
    assert.match(text, /Combination #002/);
  });

  it("treats 042, 42, #042, and 'Dee' as name/number searches rather than #hex", () => {
    assert.equal(parseHex("042"), null);
    assert.equal(parseHex("#042"), null);
    assert.equal(parseHex("Dee"), null);
    assert.deepEqual(parseHex("#fff"), [255, 255, 255]);
    assert.deepEqual(parseHex("#e63946"), [230, 57, 70]);

    const app = createTestApp({ ...createHaishokuApp(), columns: 120, rows: 32 });
    app.press("/");
    app.type("042");
    app.press("enter");
    const screen042 = app.screen().join("\n");
    assert.match(screen042, /Combination #042/);
    assert.doesNotMatch(screen042, /Nearest #hex/);

    app.press("escape");
    app.press("/");
    app.type("42");
    app.press("enter");
    assert.match(app.screen().join("\n"), /Combination #042/);

    app.press("escape");
    app.press("/");
    app.type("Dee");
    app.press("enter");
    const deeScreen = app.screen().join("\n");
    assert.doesNotMatch(deeScreen, /Nearest #hex/);
    assert.match(deeScreen, /Deep /);
  });

  it("rotates preview roles without a dead press on 3-color combinations", () => {
    // Combination #122 has 3 pigments: Carmine, Cream Yellow, Benzol Green
    const app = createTestApp({
      ...createHaishokuApp({ initialComboId: 122, initialViewMode: "preview" }),
      columns: 120,
      rows: 32,
    });
    const bgLine = () => app.screen().find((l) => l.includes("BG:")) ?? "";
    const r0 = bgLine();
    app.press("r");
    const r1 = bgLine();
    app.press("r");
    const r2 = bgLine();
    app.press("r");
    const r3 = bgLine();

    assert.notEqual(r0, r1);
    assert.notEqual(r1, r2);
    assert.equal(r3, r0);
  });

  it("supports j/k navigation, clears search on pigment Enter, and fits footer in 80 columns", () => {
    const app = createTestApp({ ...createHaishokuApp(), columns: 80, rows: 24 });
    const footer = app.screen()[23];
    assert.match(footer, /q quit/);
    assert.doesNotMatch(footer, /…/);

    app.press("j");
    app.advance(250);
    assert.match(app.screen().join("\n"), /Combination #002/);
    app.press("k");
    app.advance(250);
    assert.match(app.screen().join("\n"), /Combination #001/);

    // Pigment tab: search + Enter should clear query so combos aren't doubly filtered
    app.press("5");
    app.press("/");
    app.type("Hermosa");
    app.press("enter");
    app.press("enter");
    const afterEnter = app.screen().join("\n");
    assert.match(afterEnter, /Filtered by: Hermosa Pink/);
    assert.doesNotMatch(afterEnter, /│Hermosa/);
  });
});
