// What the macOS widget reads. Only the values shown on screen are shared.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { ProviderUsageLine } from "./usage-summary.ts";

export interface WidgetPayload {
  version: 1;
  generatedAt: string;
  providers: ProviderUsageLine[];
}

// Team-prefixed IDs only; the value becomes a folder name.
const APP_GROUP = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/;

export function widgetPayload(lines: ProviderUsageLine[], now: Date): WidgetPayload {
  return {
    version: 1,
    generatedAt: now.toISOString(),
    // Listed one by one so a new field is never shared by accident.
    providers: lines.map((line) => ({
      id: line.id,
      name: line.name,
      state: line.state,
      stale: line.stale,
      remainingPercent: line.remainingPercent,
      remainingCredits: line.remainingCredits,
      windowLabel: line.windowLabel,
      resetsAt: line.resetsAt,
      updatedAt: line.updatedAt,
    })),
  };
}

/** Only signed builds contain widget-config.json; others have no widget. */
export function readWidgetAppGroup(resourcesDirectory: string): string | null {
  try {
    const config = JSON.parse(
      readFileSync(join(resourcesDirectory, "widget-config.json"), "utf8"),
    ) as { appGroup?: unknown };
    return typeof config.appGroup === "string" && APP_GROUP.test(config.appGroup)
      ? config.appGroup
      : null;
  } catch {
    return null;
  }
}

export function writeWidgetData(appGroup: string, payload: WidgetPayload): void {
  const directory = join(homedir(), "Library", "Group Containers", appGroup);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "widget.json");
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, JSON.stringify(payload), { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}
