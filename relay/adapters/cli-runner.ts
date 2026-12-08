import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const DEFAULT_TIMEOUT_MS = 25_000;
const MAX_OUTPUT_BYTES = 1_000_000;

export type UsageCliCommand = "agy" | "gsk";

export interface CliResult {
  /** null when the process was stopped, for example on timeout. */
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Rejects with an Error whose code is "ENOENT" when the CLI is not installed. */
export type RunCli = (args: string[], options?: { timeoutMs?: number }) => Promise<CliResult>;

export interface CliRunnerOptions {
  /** Path below node_modules of the script behind a Windows npm `.cmd` shim. */
  windowsNodeScript?: string[];
}

function searchDirectories(): string[] {
  return (process.env.PATH ?? "")
    .split(delimiter)
    .map((directory) => directory.replace(/^"|"$/g, ""))
    .filter(Boolean);
}

// Windows cannot start a `.cmd` shim without a shell, so run the package's own
// script with node instead, as the Codex client does.
function resolveInvocation(
  command: UsageCliCommand,
  options: CliRunnerOptions,
): { command: string; leadingArgs: string[] } {
  if (process.platform !== "win32") return { command, leadingArgs: [] };
  const directories = searchDirectories();
  for (const directory of directories) {
    const executable = join(directory, `${command}.exe`);
    if (existsSync(executable)) return { command: executable, leadingArgs: [] };
    if (!options.windowsNodeScript || !existsSync(join(directory, `${command}.cmd`))) continue;
    const script = join(directory, "node_modules", ...options.windowsNodeScript);
    const node = directories.map((entry) => join(entry, "node.exe")).find(existsSync);
    if (node && existsSync(script)) return { command: node, leadingArgs: [script] };
  }
  return { command, leadingArgs: [] };
}

export function createCliRunner(command: UsageCliCommand, options: CliRunnerOptions = {}): RunCli {
  return (args, runOptions = {}) => {
    const invocation = resolveInvocation(command, options);
    return new Promise((resolve, reject) => {
      const child = execFile(
        invocation.command,
        [...invocation.leadingArgs, ...args],
        {
          cwd: tmpdir(),
          encoding: "utf8",
          maxBuffer: MAX_OUTPUT_BYTES,
          timeout: runOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error && "code" in error && error.code === "ENOENT") {
            reject(error);
            return;
          }
          const code = !error ? 0 : typeof error.code === "number" ? error.code : null;
          resolve({ code, stdout, stderr });
        },
      );
      // A CLI waiting for input must not hang until the timeout.
      child.stdin?.end();
    });
  };
}

/** Starts a long-running CLI command, such as a browser sign-in. */
export function spawnCli(
  command: UsageCliCommand,
  args: string[],
  options: CliRunnerOptions = {},
): ChildProcess {
  const invocation = resolveInvocation(command, options);
  return spawn(invocation.command, [...invocation.leadingArgs, ...args], {
    cwd: tmpdir(),
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    windowsHide: true,
  });
}
