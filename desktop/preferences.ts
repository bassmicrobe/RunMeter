import { USAGE_PROVIDERS, type MenuBarSource } from "./usage-summary.ts";

export interface DesktopPreferences {
  // Stays 1: an unreadable file counts as a first run and re-enables login start.
  version: 1;
  openAtLogin: boolean;
  menuBarSource?: MenuBarSource;
}

export const MENU_BAR_SOURCES: readonly MenuBarSource[] = [
  "none",
  "lowest",
  ...USAGE_PROVIDERS.map((provider) => provider.id),
];

export function parsePreferences(raw: string): DesktopPreferences | null {
  if (raw.length > 16_384) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DesktopPreferences> | null;
    if (parsed?.version !== 1 || typeof parsed.openAtLogin !== "boolean") return null;
    const source = MENU_BAR_SOURCES.find((candidate) => candidate === parsed.menuBarSource);
    return {
      version: 1,
      openAtLogin: parsed.openAtLogin,
      ...(source ? { menuBarSource: source } : {}),
    };
  } catch {
    return null;
  }
}
