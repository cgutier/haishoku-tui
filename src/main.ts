#!/usr/bin/env node
import { runApp } from "tui";
import { createHaishokuApp } from "./app.ts";
import { resolveCliAction } from "./cli.ts";

const action = resolveCliAction(process.argv.slice(2), {
  isTTY: Boolean(process.stdout.isTTY && process.stdin.isTTY) && process.env.TERM !== "dumb",
  noColorEnv: process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "",
});

if (action.kind === "print") {
  process.stdout.write(action.stdout);
  process.exit(action.exitCode);
}

if (action.kind === "error") {
  process.stderr.write(action.stderr);
  process.exit(action.exitCode);
}

const app = runApp(
  createHaishokuApp({
    ...action.appOptions,
    onQuit: () => {
      app.stop();
    },
  }),
);
