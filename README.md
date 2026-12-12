# haishoku

Sanzo Wada's *A Dictionary of Color Combinations* (配色総覧, 1933) in your terminal — 348 historical palettes and 159 pigments with perceptual `#hex` matching, live UI & WCAG contrast previews, and one-key export to CSS, Tailwind v4, Hex, and JSON.

![haishoku demo](https://raw.githubusercontent.com/cgutier/haishoku-tui/main/assets/demo.gif)

## Install

Requires **Node.js 24+** and a TrueColor terminal (Ghostty, iTerm2, Kitty, WezTerm, Alacritty, Windows Terminal).

```sh
npx haishoku-tui
```

Or install globally:

```sh
npm install -g haishoku-tui
haishoku
```

From source:

```sh
npm install
npm start
```

### Optional: native binary

If you have `clang` installed, you can compile a standalone executable via [`scriptc`](https://github.com/vercel-labs/scriptc):

```sh
npm run build:native
./haishoku
```

## CLI Usage

`haishoku` launches the interactive TUI in a terminal and prints cleanly to stdout when exporting or piping.

```sh
# Interactive TUI
haishoku                         # browse all 348 combinations
haishoku 42                      # open on Combination #042
haishoku #e63946                 # rank palettes by perceptual ΔE distance to #e63946
haishoku Salvia Blue             # filter by pigment name
haishoku --random                # open on a random combination
haishoku 42 --preview            # start in UI preview & WCAG contrast mode
haishoku --pigments              # open the 159-pigment index

# Export to stdout (works great with pbcopy / pipes)
haishoku 42 -f css               # :root { --wada-1-... }
haishoku 42 -f tailwind          # @theme { --color-wada-... }
haishoku #e63946 -f json         # nearest palette as JSON
haishoku --random -f hex         # random palette hex list

# List & filter
haishoku --list -c 4 --limit 10  # list 4-color combinations
haishoku --list --pigments       # list all 159 pigments
```

Run `haishoku --help` for the full flag reference. Respects `NO_COLOR` and `--no-color`.

## Keybindings

| Key | Action |
| --- | --- |
| `↑` `↓` / `j` `k` / mouse | Browse combinations or pigments |
| `1`–`5` | Switch tabs (`All`, `2c`, `3c`, `4c`, `Pigments`) |
| `/` | Search by name, number (`042`), or nearest `#hex` |
| `v` | Toggle Color Plate / Live UI Preview & WCAG contrast |
| `l` | Cycle plate layout (`Equal`, `60/30/10`, `Stacked`) |
| `r` | Rotate background / accent roles in Preview mode |
| `s` | Shuffle to a random entry |
| `e` | Export palette (or active pigment) to clipboard (OSC 52) |
| `Enter` | On Pigments tab: filter combinations using that pigment |
| `Esc` | Exit search / clear active filter |
| `q` / `Ctrl+C` | Quit |

Clipboard export uses OSC 52 (supported by Ghostty, iTerm2, Kitty, WezTerm, Alacritty, and tmux with `set -g set-clipboard on`). In terminals without OSC 52 (such as macOS Terminal.app), pipe stdout instead: `haishoku 42 -f css | pbcopy`.

## Development

```sh
npm run typecheck   # TypeScript check
npm test            # unit, headless TUI, CLI subprocess, and PTY E2E tests
npm run build       # compile dist/
```

## Credits

- **Sanzo Wada** (1883–1967) and **Seigensha Art** for *A Dictionary of Color Combinations*.
- **Matt DesLauriers** ([`dictionary-of-colour-combinations`](https://github.com/mattdesl/dictionary-of-colour-combinations)) and **Dain M. Blodorn Kim** ([`sanzo-wada`](https://github.com/dblodorn/sanzo-wada)) for compiling and open-sourcing the dataset.
- **Vercel Labs** for [`tui`](https://github.com/vercel-labs/tui) and [`scriptc`](https://github.com/vercel-labs/scriptc).

## License

[MIT](LICENSE)
