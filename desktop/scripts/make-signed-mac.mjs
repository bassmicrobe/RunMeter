// Builds the Developer ID signed Mac app with the widget, and notarizes it when
// a notarytool keychain profile is given. See docs/MAC_SIGNING.md.
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildWidget } from "./build-widget.mjs";

const desktopDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args) {
  execFileSync(command, args, { cwd: desktopDirectory, stdio: "inherit" });
}

function entitlementsOf(path) {
  return execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", path], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

const { RUNMETER_MAC_SIGN_IDENTITY, RUNMETER_MAC_TEAM_ID, RUNMETER_NOTARY_PROFILE } = process.env;
if (process.platform !== "darwin") throw new Error("The Mac build runs on macOS only.");
if (!RUNMETER_MAC_SIGN_IDENTITY || !/^[A-Z0-9]{10}$/.test(RUNMETER_MAC_TEAM_ID ?? "")) {
  throw new Error("Set RUNMETER_MAC_SIGN_IDENTITY and RUNMETER_MAC_TEAM_ID. See docs/MAC_SIGNING.md.");
}

const appGroup = `${RUNMETER_MAC_TEAM_ID}.jp.cybereye-tech.runmeter`;
run("npm", ["run", "typecheck"]);
// The build clears dist, so the widget is built after it.
run("npm", ["run", "build"]);
buildWidget({ outputDirectory: join(desktopDirectory, "dist", "widget"), appGroup });
run(join(desktopDirectory, "node_modules", ".bin", "electron-forge"), ["make", "--platform=darwin"]);
run("npm", ["run", "verify:licenses"]);

const app = join(desktopDirectory, "out", `RunMeter-darwin-${process.arch}`, "RunMeter.app");
run("codesign", ["--verify", "--deep", "--strict", app]);
// The signing library does not treat .appex as a bundle, so check the result.
const widget = entitlementsOf(join(app, "Contents", "PlugIns", "RunMeterWidget.appex"));
if (!widget.includes("com.apple.security.app-sandbox") || !widget.includes(appGroup)) {
  throw new Error("The widget was not signed with its own entitlements.");
}
if (!entitlementsOf(app).includes(appGroup)) {
  throw new Error("The app was not signed with the App Group entitlement.");
}
if (RUNMETER_NOTARY_PROFILE) {
  run("spctl", ["-a", "-vv", app]);
  run("xcrun", ["stapler", "validate", app]);
} else {
  console.log("Signed but not notarized: set RUNMETER_NOTARY_PROFILE for a distributable build.");
}
