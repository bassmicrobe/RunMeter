import assert from "node:assert/strict";
import test from "node:test";

import type { ProviderSnapshot, UsageWindow } from "../../relay/core/types.ts";
import { parsePreferences } from "../preferences.ts";
import { menuBarTitle, menuLineText, summarizeUsage } from "../usage-summary.ts";

const NOW = new Date("2026-12-09T00:00:00Z");
const LATER = "2026-12-09T05:00:00Z";
const PAST = "2026-12-08T05:00:00Z";

function usageWindow(label: string, usedPercent: number | null, resetsAt: string | null): UsageWindow {
  return { id: label, label, usedPercent, resetsAt, source: "provider", estimated: false };
}

function snapshot(providerId: string, windows: UsageWindow[]): ProviderSnapshot {
  return {
    providerId, displayName: providerId, status: "connected", ingestion: "poll",
    updatedAt: NOW.toISOString(), windows, dailyUsage: [],
  };
}

test("the summary shows the tightest live window and never a reset-expired value", () => {
  const lines = summarizeUsage([
    snapshot("genspark", [{ ...usageWindow("残りクレジット", null, null), remaining: 9234 }]),
    snapshot("codex", [usageWindow("週の枠", 20, LATER), usageWindow("5時間枠", 38, LATER)]),
    snapshot("claude", [usageWindow("5時間枠", 10, PAST)]),
  ], NOW);

  assert.deepEqual(lines.map(menuLineText), [
    "Codex　残り62%（5時間枠）",
    "Claude　更新待ち",
    "Genspark　残り9,234クレジット",
  ]);
  assert.equal(menuBarTitle(lines, "lowest"), "Codex 62%");
  assert.equal(menuBarTitle(lines, "genspark"), "Genspark 9.2k");
  assert.equal(menuBarTitle(lines, "claude"), "");
});

test("v0.1.0 preferences keep the login choice", () => {
  assert.deepEqual(parsePreferences('{"version":1,"openAtLogin":false}'), {
    version: 1,
    openAtLogin: false,
  });
});
