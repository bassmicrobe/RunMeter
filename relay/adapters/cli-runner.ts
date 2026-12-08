import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const DEFAULT_TIMEOUT_MS = 25_000;
const MAX_OUTPUT_LENGTH = 1_000_000;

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

function start(command: UsageCliCommand, args: string[], options: CliRunnerOptions): ChildProcess {
  const invocation = resolveInvocation(command, options);
  return spawn(invocation.command, [...invocation.leadingArgs, ...args], {
    cwd: tmpdir(),
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    windowsHide: true,
    // A version manager's shim runs the real CLI as its own child, so the CLI
    // gets a process group that can be stopped as a whole.
    detached: process.platform !== "win32",
  });
}

export function stopCli(child: ChildProcess): void {
  try {
    if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL");
    else child.kill();
  } catch {
    // The processes have already exited.
  }
}

export function createCliRunner(command: UsageCliCommand, options: CliRunnerOptions = {}): RunCli {
  return (args, runOptions = {}) =>
    new Promise((resolve, reject) => {
      const child = start(command, args, options);
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        stopCli(child);
      }, runOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
        stdout = (stdout + chunk).slice(0, MAX_OUTPUT_LENGTH);
      });
      child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
        stderr = (stderr + chunk).slice(0, MAX_OUTPUT_LENGTH);
      });
      child.once("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        if (error.code === "ENOENT") reject(error);
        else resolve({ code: null, stdout, stderr });
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve({ code: timedOut ? null : code, stdout, stderr });
      });
    });
}

/** Starts a long-running CLI command, such as a browser sign-in. Stop it with stopCli. */
export function spawnCli(
  command: UsageCliCommand,
  args: string[],
  options: CliRunnerOptions = {},
): ChildProcess {
  return start(command, args, options);
}
