import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import { createAntigravityAdapter, parseAntigravityUsage } from "../adapters/antigravity.ts";
import { createCliRunner, type CliResult } from "../adapters/cli-runner.ts";
import { CliUsageAdapter } from "../adapters/cli-usage.ts";
import { RelayStore } from "../storage.ts";

const ROWS =
  "Gemini Models\tWeekly Limit Remaining\t79%\t2026-12-13T04:36:10Z\n" +
  "Gemini Models\tFive Hour Limit Remaining\t94%\t1970-01-01T00:00:00Z\n" +
  "Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z\n";

test("Antigravity usage maps Gemini rows to used percent and never invents missing windows", () => {
  assert.deepEqual(
    parseAntigravityUsage(ROWS).map((window) => [window.id, window.usedPercent, window.resetsAt]),
    [
      ["gemini:5h", 6, null],
      ["gemini:weekly", 21, "2026-12-13T04:36:10.000Z"],
    ],
  );
  assert.deepEqual(parseAntigravityUsage(ROWS.split("\n")[0]), []);
});

test("a CLI provider reads only after connect, shares one running read and keeps old values on failure", async (t) => {
  const store = new RelayStore(":memory:");
  t.after(() => store.close());
  let runs = 0;
  let stdout = ROWS;
  const adapter = createAntigravityAdapter(store, async (): Promise<CliResult> => {
    runs += 1;
    return { code: 0, stdout, stderr: "" };
  });

  await adapter.getStatus();
  assert.equal(runs, 0);

  const [connected] = await Promise.all([adapter.connect({}), adapter.refresh()]);
  assert.equal(connected.kind, "connected");
  assert.equal(runs, 1);
  await Promise.all([adapter.refresh(), adapter.refresh()]);
  assert.equal(runs, 2);

  stdout = "unexpected output";
  const failed = await adapter.refresh();
  assert.equal(failed.status, "degraded");
  assert.equal(failed.windows.length, 2);
});

test("an unfinished sign-in stops being 'connecting' after ten minutes", async (t) => {
  const store = new RelayStore(":memory:");
  t.after(() => store.close());
  let now = 0;
  const adapter = new CliUsageAdapter(store, {
    id: "genspark",
    displayName: "Genspark",
    read: async () => ({ kind: "signed-out" }),
    signIn: async () => ({ type: "instructions", title: "sign in", steps: [] }),
    installHint: "",
    now: () => now,
  });

  await adapter.connect({});
  assert.equal((await adapter.getStatus()).status, "connecting");

  now = 10 * 60_000;
  await adapter.getStatus();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await adapter.getStatus()).status, "error");
});

test("a CLI whose child keeps the pipes is given up at the timeout", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "runmeter-cli-"));
  const previousPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = previousPath;
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  // Like a version manager's shim: the work happens in a child that keeps the
  // pipes, here in a group of its own so that no kill closes them for us.
  const script = [
    'require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"],',
    '  { stdio: "inherit", detached: true });',
    "setTimeout(() => {}, 8000);",
  ].join("\n");
  if (process.platform === "win32") {
    writeFileSync(join(directory, "gsk.cmd"), "");
    mkdirSync(join(directory, "node_modules", "fake"), { recursive: true });
    writeFileSync(join(directory, "node_modules", "fake", "index.js"), script);
  } else {
    writeFileSync(join(directory, "gsk"), `#!/usr/bin/env node\n${script}`);
    chmodSync(join(directory, "gsk"), 0o755);
  }
  process.env.PATH = `${directory}${delimiter}${previousPath}`;

  const started = Date.now();
  const run = createCliRunner("gsk", { windowsNodeScript: ["fake", "index.js"] });
  const result = await run(["me"], { timeoutMs: 500 });
  assert.equal(result.code, null);
  assert.ok(Date.now() - started < 5_000);
});
