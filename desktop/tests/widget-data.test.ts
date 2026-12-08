import assert from "node:assert/strict";
import test from "node:test";

import type { ProviderUsageLine } from "../usage-summary.ts";
import { widgetPayload } from "../widget-data.ts";

test("the widget file carries only the displayed values", () => {
  const line = {
    id: "codex", name: "Codex", state: "ok", stale: false,
    remainingPercent: 62, remainingCredits: null, windowLabel: "5時間枠",
    resetsAt: null, updatedAt: null,
    accountId: "must-not-be-shared",
  } as ProviderUsageLine;

  const payload = widgetPayload([line], new Date("2026-12-09T00:00:00Z"));

  assert.deepEqual(Object.keys(payload.providers[0]!), [
    "id", "name", "state", "stale", "remainingPercent", "remainingCredits",
    "windowLabel", "resetsAt", "updatedAt",
  ]);
});
