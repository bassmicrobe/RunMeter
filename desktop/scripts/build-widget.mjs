// Builds the macOS widget extension with swiftc, without an Xcode project.
// Signing is a separate step: the written entitlements files belong to it.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktopDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectory = join(desktopDirectory, "widget");
export const APP_GROUP_PATTERN = /^(?:[A-Z0-9]{10}\.)?[A-Za-z0-9.-]+$/;

function fill(name, values) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`__${key}__`, value),
    readFileSync(join(sourceDirectory, name), "utf8"),
  );
}

/** Returns the path of the unsigned RunMeterWidget.appex. */
export function buildWidget({ outputDirectory, appGroup }) {
  if (!APP_GROUP_PATTERN.test(appGroup)) throw new Error("The App Group ID is not valid.");
  const { version } = JSON.parse(readFileSync(join(desktopDirectory, "package.json"), "utf8"));
  const appex = join(outputDirectory, "RunMeterWidget.appex");
  rmSync(appex, { recursive: true, force: true });
  mkdirSync(join(appex, "Contents", "MacOS"), { recursive: true });
  writeFileSync(
    join(appex, "Contents", "Info.plist"),
    // Bundle versions allow numbers and dots only.
    fill("Info.plist", { VERSION: version.split("-")[0], APP_GROUP: appGroup }),
  );
  for (const name of ["widget.entitlements.plist", "app.entitlements.plist"]) {
    writeFileSync(join(outputDirectory, name), fill(name, { APP_GROUP: appGroup }));
  }
  // Read by the app to know where to write; only signed builds include it.
  writeFileSync(join(outputDirectory, "widget-config.json"), JSON.stringify({ appGroup }));
  const sdk = execFileSync("xcrun", ["--sdk", "macosx", "--show-sdk-path"], { encoding: "utf8" }).trim();
  execFileSync(
    "xcrun",
    [
      "swiftc",
      "-sdk", sdk,
      "-target", "arm64-apple-macos14.0",
      "-O",
      "-parse-as-library",
      "-application-extension",
      // App extensions start in Foundation's extension loop, not in main().
      "-Xlinker", "-e", "-Xlinker", "_NSExtensionMain",
      "-o", join(appex, "Contents", "MacOS", "RunMeterWidget"),
      join(sourceDirectory, "RunMeterWidget.swift"),
    ],
    { stdio: "inherit" },
  );
  return appex;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Without signing variables this only checks that the widget compiles.
  const team = process.env.RUNMETER_MAC_TEAM_ID;
  const appGroup = `${team ? `${team}.` : ""}jp.cybereye-tech.runmeter`;
  console.log(buildWidget({ outputDirectory: join(desktopDirectory, "dist", "widget"), appGroup }));
}
