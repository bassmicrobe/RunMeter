import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NODE_VERSION = "24.23.0";
const NODE_LICENSE_SHA256 =
  "0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b";
// Official nodejs.org archives from SHASUMS256.txt. npm has no maintained
// darwin-arm64 Node package, so macOS builds download the release directly.
const DARWIN_ARCHIVE_SHA256 = {
  arm64: "fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6",
  x64: "fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666",
};
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const desktopDirectory = resolve(scriptDirectory, "..");
const bridgeDirectory = resolve(desktopDirectory, "dist", "bridge");

async function download(url, timeout) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    throw new Error(`Could not download ${url} (${response.status}).`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function prepareWindowsRuntime() {
  const nodeExecutable = resolve(
    desktopDirectory,
    "node_modules",
    "node-win-x64",
    "bin",
    "node.exe",
  );
  if (!existsSync(nodeExecutable)) {
    throw new Error(
      `Pinned Node.js runtime is missing. Run npm install in ${desktopDirectory}.`,
    );
  }
  copyFileSync(nodeExecutable, resolve(bridgeDirectory, "node.exe"));
}

async function prepareDarwinRuntime(arch) {
  const expected = DARWIN_ARCHIVE_SHA256[arch];
  if (!expected) throw new Error(`Unsupported macOS architecture: ${arch}`);
  const name = `node-v${NODE_VERSION}-darwin-${arch}`;
  const cacheDirectory = resolve(desktopDirectory, "node_modules", ".cache", "runmeter-node");
  const archivePath = resolve(cacheDirectory, `${name}.tar.gz`);
  mkdirSync(cacheDirectory, { recursive: true });
  if (!existsSync(archivePath) || sha256(readFileSync(archivePath)) !== expected) {
    const archive = await download(
      `https://nodejs.org/dist/v${NODE_VERSION}/${name}.tar.gz`,
      120_000,
    );
    // Verify before anything from the archive is extracted or cached.
    if (sha256(archive) !== expected) {
      throw new Error("The downloaded Node.js archive did not match the pinned checksum.");
    }
    writeFileSync(archivePath, archive);
  }
  const extractDirectory = resolve(desktopDirectory, "dist", "bridge-node-extract");
  rmSync(extractDirectory, { recursive: true, force: true });
  mkdirSync(extractDirectory, { recursive: true });
  execFileSync("tar", ["-xzf", archivePath, "-C", extractDirectory, `${name}/bin/node`]);
  const target = resolve(bridgeDirectory, "node");
  copyFileSync(resolve(extractDirectory, name, "bin", "node"), target);
  chmodSync(target, 0o755);
  rmSync(extractDirectory, { recursive: true, force: true });
}

// The Bridge runtime must match the machine that runs the packaged app, and
// Electron Forge packages for the build host, so the host selects the runtime.
mkdirSync(bridgeDirectory, { recursive: true });
if (process.platform === "win32") {
  prepareWindowsRuntime();
} else if (process.platform === "darwin") {
  await prepareDarwinRuntime(process.arch);
} else {
  throw new Error(`Desktop builds support Windows and macOS, not ${process.platform}.`);
}

const license = await download(
  `https://raw.githubusercontent.com/nodejs/node/v${NODE_VERSION}/LICENSE`,
  15_000,
);
if (sha256(license) !== NODE_LICENSE_SHA256) {
  throw new Error("The downloaded Node.js license did not match the pinned checksum.");
}
writeFileSync(resolve(bridgeDirectory, "NODE-LICENSE.txt"), license);
writeFileSync(
  resolve(bridgeDirectory, "runtime.json"),
  `${JSON.stringify({ nodeVersion: NODE_VERSION }, null, 2)}\n`,
  "utf8",
);
