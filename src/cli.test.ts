import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { resolveCliAction } from "./cli.ts";
import { PIGMENTS } from "./data.ts";
import { VERSION } from "./version.ts";

const MAIN_TS = fileURLToPath(new URL("./main.ts", import.meta.url));

function runCli(args: string[], env?: Record<string, string>) {
  return spawnSync(process.execPath, [MAIN_TS, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function hasPython3(): boolean {
  const res = spawnSync("python3", ["-c", "import pty, termios, select"], { encoding: "utf8" });
  return res.status === 0;
}

/**
 * Spawns the real CLI inside a POSIX pseudo-terminal (PTY), sends timed ANSI
 * keystrokes, and returns the raw ANSI output + process exit code.
 */
function runInPty(
  args: string[],
  steps: Array<{ waitFor: string; send: string }>,
  timeoutSec = 6,
): { exitCode: number; output: string } {
  const pyScript = `
import json, os, pty, select, struct, fcntl, termios, time, sys

cmd = json.loads(sys.argv[1])
steps = json.loads(sys.argv[2])
timeout = float(sys.argv[3])

pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLORTERM"] = "truecolor"
    os.execvp(cmd[0], cmd)

# Set 120x32 terminal size
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 120, 0, 0))

buf = b""
step_idx = 0
deadline = time.monotonic() + timeout

while time.monotonic() < deadline:
    r, _, _ = select.select([fd], [], [], 0.05)
    eof = False
    if r:
        try:
            chunk = os.read(fd, 65536)
            if not chunk:
                eof = True
            else:
                buf += chunk
        except OSError:
            eof = True
    if step_idx < len(steps):
        target = steps[step_idx]["waitFor"].encode("utf-8")
        if target in buf:
            os.write(fd, steps[step_idx]["send"].encode("utf-8"))
            step_idx += 1
    wpid, status = os.waitpid(pid, os.WNOHANG)
    if wpid == pid or eof:
        if wpid == 0:
            _, status = os.waitpid(pid, 0)
        # Drain any remaining bytes
        while not eof:
            r2, _, _ = select.select([fd], [], [], 0.05)
            if not r2:
                break
            try:
                c2 = os.read(fd, 65536)
                if not c2:
                    break
                buf += c2
            except OSError:
                break
        code = os.waitstatus_to_exitcode(status)
        print(json.dumps({"exitCode": code, "output": buf.decode("utf-8", errors="replace")}))
        sys.exit(0)

try:
    os.kill(pid, 9)
except OSError:
    pass
_, status = os.waitpid(pid, 0)
print(json.dumps({"exitCode": -1, "output": buf.decode("utf-8", errors="replace"), "stepIdx": step_idx}))
`;

  const res = spawnSync(
    "python3",
    ["-c", pyScript, JSON.stringify([process.execPath, MAIN_TS, ...args]), JSON.stringify(steps), String(timeoutSec)],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 0, `PTY harness failed: ${res.stderr}`);
  return JSON.parse(res.stdout) as { exitCode: number; output: string };
}

describe("Haishoku CLI (subprocess E2E)", () => {
  it("prints help and version cleanly", () => {
    const help = runCli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage:/);
    assert.match(help.stdout, /--format/);

    const ver = runCli(["-v"]);
    assert.equal(ver.status, 0);
    assert.equal(ver.stdout.trim(), VERSION);
  });

  it("exports combinations in css, tailwind, hex, and json formats", () => {
    const css = runCli(["42", "-f", "css"]);
    assert.equal(css.status, 0);
    assert.match(css.stdout, /Combination #042/);
    assert.match(css.stdout, /--wada-1-yellow-ocher: #e2b540;/);

    const tw = runCli(["42", "--format=tailwind"]);
    assert.equal(tw.status, 0);
    assert.match(tw.stdout, /@theme \{/);
    assert.match(tw.stdout, /--color-wada-violet: #4f4086;/);

    const hex = runCli(["42", "-f", "hex"]);
    assert.equal(hex.status, 0);
    assert.equal(hex.stdout.trim(), "#e2b540, #4f4086");

    const json = runCli(["42", "-f", "json"]);
    assert.equal(json.status, 0);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.combination, 42);
    assert.equal(parsed.colors.length, 2);
  });

  it("matches nearest combination by #hex (including deltaE in JSON) and supports multi-word pigment queries", () => {
    const near = runCli(["#e2b540", "-f", "json"]);
    assert.equal(near.status, 0);
    const parsed = JSON.parse(near.stdout);
    assert.ok(parsed.colors.some((c: { hex: string }) => c.hex === "#e2b540"));
    assert.equal(parsed.deltaE, 0);

    const pigment = runCli(["Hermosa", "Pink", "--pigments", "-f", "hex"]);
    assert.equal(pigment.status, 0);
    assert.match(pigment.stdout.trim(), /^#[0-9a-f]{6}$/);
  });

  it("selects the nearest pigment when launching TUI with --pigments #hex", () => {
    const action = resolveCliAction(["--pigments", "#e63946"], { isTTY: true });
    assert.equal(action.kind, "tui");
    assert.equal(action.appOptions.initialTab, "pigments");
    assert.notEqual(action.appOptions.initialPigmentId, undefined);
    const picked = PIGMENTS[action.appOptions.initialPigmentId!];
    assert.equal(picked.name, "Carmine");
  });

  it("outputs empty string on empty --list with -f hex|css and shuffles with --list --random", () => {
    const emptyHex = runCli(["--list", "zzzznotacolor", "-f", "hex"]);
    assert.equal(emptyHex.status, 0);
    assert.equal(emptyHex.stdout, "");

    const emptyCss = runCli(["--list", "--pigments", "zzzznotacolor", "-f", "css"]);
    assert.equal(emptyCss.status, 0);
    assert.equal(emptyCss.stdout, "");

    const shuffled = resolveCliAction(["--list", "--random", "--limit", "3"], {
      isTTY: false,
      random: () => 0.5,
    });
    assert.equal(shuffled.kind, "print");
    assert.doesNotMatch(shuffled.stdout, /^#001[\s\S]*#002[\s\S]*#003/);
  });

  it("lists combinations and pigments with --list, --colors, and --limit", () => {
    const list = runCli(["--list", "-c", "4", "--limit", "5"]);
    assert.equal(list.status, 0);
    const lines = list.stdout.trim().split("\n");
    assert.equal(lines.length, 5);
    // Piped stdout should not contain ANSI escape codes
    assert.doesNotMatch(list.stdout, /\x1b\[/);

    const pigments = runCli(["--list", "--pigments", "--limit", "3", "-f", "json"]);
    assert.equal(pigments.status, 0);
    const parsed = JSON.parse(pigments.stdout);
    assert.equal(parsed.length, 3);
    assert.ok(parsed[0].name);
  });

  it("supports --random with --format", () => {
    const res = runCli(["--random", "-f", "hex"]);
    assert.equal(res.status, 0);
    assert.match(res.stdout.trim(), /^#[0-9a-f]{6}(, #[0-9a-f]{6})+$/);
  });

  it("prints a plain-text summary when piped with a target and exits 2 when piped with no args", () => {
    const summary = runCli(["42"]);
    assert.equal(summary.status, 0);
    assert.match(summary.stdout, /Combination #042/);
    assert.match(summary.stdout, /Yellow Ocher/);
    assert.doesNotMatch(summary.stdout, /\x1b\[/);

    const noArgs = runCli([]);
    assert.equal(noArgs.status, 2);
    assert.match(noArgs.stderr, /requires a terminal \(TTY\)/);
  });

  it("returns proper exit codes on invalid options, out-of-range IDs, and empty matches", () => {
    const badFlag = runCli(["--nope"]);
    assert.equal(badFlag.status, 2);
    assert.match(badFlag.stderr, /Unknown option/);

    const badFormat = runCli(["42", "-f", "yaml"]);
    assert.equal(badFormat.status, 2);
    assert.match(badFormat.stderr, /Invalid format/);

    const badId = runCli(["999"]);
    assert.equal(badId.status, 2);
    assert.match(badId.stderr, /valid range: 1-348/);

    const noMatch = runCli(["zzzznotacolor", "-f", "hex"]);
    assert.equal(noMatch.status, 1);
    assert.match(noMatch.stderr, /no combinations match/);

    const comboWithColors = runCli(["42", "-c", "4", "-f", "hex"]);
    assert.equal(comboWithColors.status, 2);
    assert.match(comboWithColors.stderr, /Cannot combine/);

    const pigmentsWithColors = runCli(["--pigments", "-c", "3", "--list"]);
    assert.equal(pigmentsWithColors.status, 2);
    assert.match(pigmentsWithColors.stderr, /Cannot combine/);

    const dumbTerm = runCli(["42"], { TERM: "dumb", NO_COLOR: "1" });
    assert.equal(dumbTerm.status, 0);
    assert.match(dumbTerm.stdout, /Combination #042/);
    assert.doesNotMatch(dumbTerm.stdout, /\x1b\[/);
  });
});

describe("Haishoku TUI (PTY E2E)", { skip: !hasPython3() }, () => {
  it("runs in a real PTY, responds to arrow/mode keys, and restores terminal on q", () => {
    const { exitCode, output } = runInPty([], [
      { waitFor: "Combination #001", send: "\x1b[B" }, // Down arrow -> #002 (Dark Tyrian Blue)
      { waitFor: "Dark Tyrian Blue", send: "v" },      // Preview mode
      { waitFor: "PAIRWISE WCAG CONTRAST", send: "q" }, // Quit cleanly
    ]);

    assert.equal(exitCode, 0);
    assert.match(output, /HAISHOKU/);
    assert.match(output, /Dark Tyrian Blue/);
    assert.match(output, /PAIRWISE WCAG CONTRAST/);
    // Alternate screen entered and cleanly exited
    assert.match(output, /\x1b\[\?1049h/);
    assert.match(output, /\x1b\[\?1049l/);
  });

  it("opens directly on a CLI-specified combination in a PTY and exits cleanly on Ctrl+C", () => {
    const { exitCode, output } = runInPty(["42"], [
      { waitFor: "Combination #042", send: "\x03" }, // Ctrl+C
    ]);

    assert.equal(exitCode, 130);
    assert.match(output, /Combination #042/);
    assert.match(output, /Yellow Ocher/);
    assert.match(output, /\x1b\[\?1049l/);
  });
});
