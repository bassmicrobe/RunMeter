import assert from "node:assert/strict";
import test from "node:test";

import { createAntigravityAdapter, parseAntigravityUsage } from "../adapters/antigravity.ts";
import type { CliResult } from "../adapters/cli-runner.ts";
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
