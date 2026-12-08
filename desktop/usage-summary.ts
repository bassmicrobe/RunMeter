// The remaining-usage values shown in the resident menu and beside the Mac
// menu bar icon. Pure functions so they can be tested without Electron.
import type { ProviderSnapshot, UsageWindow } from "../relay/core/types.ts";

export const USAGE_PROVIDERS = [
  { id: "codex", name: "Codex" },
  { id: "claude", name: "Claude" },
  { id: "antigravity", name: "Gemini" },
  { id: "genspark", name: "Genspark" },
] as const;

export type UsageProviderId = (typeof USAGE_PROVIDERS)[number]["id"];
export type MenuBarSource = "none" | "lowest" | UsageProviderId;

export interface ProviderUsageLine {
  id: UsageProviderId;
  name: string;
  state: "ok" | "waiting" | "unavailable";
  stale: boolean;
  remainingPercent: number | null;
  remainingCredits: number | null;
  windowLabel: string | null;
  resetsAt: string | null;
  updatedAt: string | null;
}

function remainingPercentOf(window: UsageWindow): number | null {
  if (window.usedPercent === null || !Number.isFinite(window.usedPercent)) return null;
  return Math.min(100, Math.max(0, 100 - window.usedPercent));
}

function summarizeProvider(
  provider: (typeof USAGE_PROVIDERS)[number],
  snapshot: ProviderSnapshot,
  now: Date,
): ProviderUsageLine {
  const line: ProviderUsageLine = {
    id: provider.id,
    name: provider.name,
    state: "unavailable",
    stale: false,
    remainingPercent: null,
    remainingCredits: null,
    windowLabel: null,
    resetsAt: null,
    updatedAt: snapshot.updatedAt,
  };
  // A window whose reset time has passed no longer describes the current quota.
  const live = snapshot.windows.filter(
    (window) => window.resetsAt === null || Date.parse(window.resetsAt) > now.getTime(),
  );
  if (snapshot.windows.length > 0 && live.length === 0) return { ...line, state: "waiting" };

  const tightest = live
    .map((window) => ({ window, percent: remainingPercentOf(window) }))
    .filter((entry): entry is { window: UsageWindow; percent: number } => entry.percent !== null)
    .sort((left, right) => left.percent - right.percent)[0];
  const balance = live.find((window) => window.remaining !== undefined);
  const chosen = tightest?.window ?? balance;
  if (!chosen) return line;
  return {
    ...line,
    state: "ok",
    stale: snapshot.status === "degraded" || snapshot.status === "error",
    remainingPercent: tightest?.percent ?? null,
    remainingCredits: tightest ? null : (chosen.remaining ?? null),
    windowLabel: chosen.label,
    resetsAt: chosen.resetsAt,
  };
}

/** One line for each connected service, in a fixed order. */
export function summarizeUsage(snapshots: ProviderSnapshot[], now: Date): ProviderUsageLine[] {
  return USAGE_PROVIDERS.flatMap((provider) => {
    const snapshot = snapshots.find((candidate) => candidate.providerId === provider.id);
    if (!snapshot || snapshot.status === "disconnected") return [];
    return [summarizeProvider(provider, snapshot, now)];
  });
}

export function menuLineText(line: ProviderUsageLine): string {
  if (line.state === "waiting") return `${line.name}　更新待ち`;
  const value =
    line.remainingPercent !== null
      ? `残り${Math.floor(line.remainingPercent)}%（${line.windowLabel}）`
      : line.remainingCredits !== null
        ? `残り${Math.floor(line.remainingCredits).toLocaleString("ja-JP")}クレジット`
        : null;
  if (value === null) return `${line.name}　取得できません`;
  return `${line.name}　${value}${line.stale ? "・前回取得" : ""}`;
}

function shortCredits(credits: number): string {
  return credits < 1_000 ? String(Math.floor(credits)) : `${(Math.floor(credits / 100) / 10).toFixed(1)}k`;
}

/** Text beside the menu bar icon; empty when there is no current value. */
export function menuBarTitle(lines: ProviderUsageLine[], source: MenuBarSource): string {
  if (source === "none") return "";
  const line =
    source === "lowest"
      ? lines
          .filter((candidate) => candidate.remainingPercent !== null)
          .sort((left, right) => left.remainingPercent! - right.remainingPercent!)[0]
      : lines.find((candidate) => candidate.id === source);
  if (line?.remainingPercent != null) return `${line.name} ${Math.floor(line.remainingPercent)}%`;
  if (line?.remainingCredits != null) return `${line.name} ${shortCredits(line.remainingCredits)}`;
  return "";
}
