import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import { createAntigravityAdapter, parseAntigravityUsage } from "../adapters/antigravity.ts";
import { createCliRunner, type CliResult } from "../adapters/cli-runner.ts";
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

  assert.equal((await adapter.connect({})).kind, "connected");
  await Promise.all([adapter.refresh(), adapter.refresh()]);
  assert.equal(runs, 2);

  stdout = "unexpected output";
  const failed = await adapter.refresh();
  assert.equal(failed.status, "degraded");
  assert.equal(failed.windows.length, 2);
});

test("a CLI that hangs behind a wrapper is stopped at the timeout", { skip: process.platform === "win32" }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "runmeter-cli-"));
  const previousPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = previousPath;
    rmSync(directory, { recursive: true, force: true });
  });
  // Like a version manager's shim: the work happens in a child that keeps the pipes.
  writeFileSync(join(directory, "gsk"), "#!/bin/sh\nsleep 30 &\nwait\n");
  chmodSync(join(directory, "gsk"), 0o755);
  process.env.PATH = `${directory}${delimiter}${previousPath}`;

  const started = Date.now();
  const result = await createCliRunner("gsk")(["me"], { timeoutMs: 300 });
  assert.equal(result.code, null);
  assert.ok(Date.now() - started < 5_000);
});
