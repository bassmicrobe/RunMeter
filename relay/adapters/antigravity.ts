import type { UsageWindow } from "../core/types.ts";
import type { RelayStore } from "../storage.ts";
import { createCliRunner, type RunCli } from "./cli-runner.ts";
import { CliUsageAdapter, type CliUsageResult } from "./cli-usage.ts";

const GEMINI_GROUP = "Gemini Models";
const GEMINI_WINDOWS = [
  { source: "Five Hour Limit Remaining", id: "gemini:5h", label: "5時間枠" },
  { source: "Weekly Limit Remaining", id: "gemini:weekly", label: "週の枠" },
] as const;

function resetTime(value: string): string | null {
  const time = new Date(value.trim());
  // The CLI prints 1970-01-01 for a window that has not started yet.
  return Number.isNaN(time.getTime()) || time.getUTCFullYear() <= 1970
    ? null
    : time.toISOString();
}

/** Reads the tab-separated `agy -p /usage` table. Partial output yields []. */
export function parseAntigravityUsage(stdout: string): UsageWindow[] {
  const rows = stdout
    .split(/\r?\n/)
    .map((line) => line.split("\t"))
    .filter((columns) => columns.length === 4 && columns[0] === GEMINI_GROUP);
  const windows: UsageWindow[] = [];
  for (const definition of GEMINI_WINDOWS) {
    const row = rows.find((columns) => columns[1] === definition.source);
    const match = row ? /^(\d+(?:\.\d+)?)%$/.exec(row[2].trim()) : null;
    const remaining = match ? Number(match[1]) : Number.NaN;
    if (!row || !(remaining >= 0 && remaining <= 100)) return [];
    windows.push({
      id: definition.id,
      label: definition.label,
      usedPercent: Math.round((100 - remaining) * 100) / 100,
      resetsAt: resetTime(row[3]),
      source: "provider",
      estimated: false,
    });
  }
  return windows;
}

async function readAntigravityUsage(
  run: RunCli,
  signal?: AbortSignal,
): Promise<CliUsageResult> {
  try {
    // The unmodified CLI prints its own /usage; its sign-in never leaves agy.
    const result = await run(["-p", "/usage", "--print-timeout", "20s"], { signal });
    const windows = parseAntigravityUsage(result.stdout);
    if (windows.length > 0) return { kind: "ok", windows };
    return /log ?in|sign ?in|authenticat/i.test(`${result.stdout}\n${result.stderr}`)
      ? { kind: "signed-out" }
      : { kind: "unavailable" };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "not-installed" }
      : { kind: "unavailable" };
  }
}

export function createAntigravityAdapter(
  store: RelayStore,
  run: RunCli = createCliRunner("agy"),
): CliUsageAdapter {
  return new CliUsageAdapter(store, {
    id: "antigravity",
    displayName: "Gemini（Antigravity）",
    read: (signal) => readAntigravityUsage(run, signal),
    signIn: async () => ({
      type: "instructions",
      title: "Antigravityにログイン",
      steps: ["ターミナルで agy を起動し、画面の案内に従ってGoogleアカウントでログインします"],
      command: "agy",
    }),
    installHint:
      "Antigravity CLI（agy）が見つかりません。インストールしてから、RunMeterを再起動してください。",
  });
}
