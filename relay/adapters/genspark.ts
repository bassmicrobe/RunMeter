import type { ProviderConnectAction } from "../core/types.ts";
import type { RelayStore } from "../storage.ts";
import {
  abandonCli,
  createCliRunner,
  spawnCli,
  type CliRunnerOptions,
  type RunCli,
} from "./cli-runner.ts";
import { CliUsageAdapter, type CliUsageResult } from "./cli-usage.ts";

export const GENSPARK_CLI_OPTIONS: CliRunnerOptions = {
  windowsNodeScript: ["@genspark", "cli", "dist", "index.js"],
};

const LOGIN_URL = /Login URL:\s*(https:\/\/www\.genspark\.ai\/\S+)/;
const LOGIN_URL_TIMEOUT_MS = 10_000;
// `gsk login` itself gives up after 600 seconds.
const LOGIN_LIFETIME_MS = 600_000;

export interface GensparkLogin {
  url: string;
  cancel(): void;
  /** Resolves when the sign-in process has exited. */
  done: Promise<void>;
}

/** Keeps only the plan name and balance; the account's identity is discarded. */
export function parseGensparkAccount(stdout: string): { balance: number; planType?: string } | null {
  try {
    const parsed = JSON.parse(stdout.slice(stdout.indexOf("{"))) as {
      data?: { credit_balance?: unknown; plan_display?: unknown };
    };
    const balance = parsed.data?.credit_balance;
    if (typeof balance !== "number" || !Number.isFinite(balance) || balance < 0) return null;
    const plan = parsed.data?.plan_display;
    return {
      balance,
      ...(typeof plan === "string" && plan ? { planType: plan.slice(0, 40) } : {}),
    };
  } catch {
    return null;
  }
}

export async function readGensparkUsage(
  run: RunCli,
  signal?: AbortSignal,
): Promise<CliUsageResult> {
  try {
    const result = await run(["me"], { signal });
    if (result.code !== 0) {
      return /API key|401|unauthori[sz]ed/i.test(result.stderr)
        ? { kind: "signed-out" }
        : { kind: "unavailable" };
    }
    const account = parseGensparkAccount(result.stdout);
    if (!account) return { kind: "unavailable" };
    return {
      kind: "ok",
      ...(account.planType ? { planType: account.planType } : {}),
      windows: [
        {
          id: "genspark:credits",
          label: "残りクレジット",
          usedPercent: null,
          resetsAt: null,
          source: "provider",
          estimated: false,
          remaining: account.balance,
          unit: "credits",
        },
      ],
    };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "not-installed" }
      : { kind: "unavailable" };
  }
}

function startGensparkLogin(): Promise<GensparkLogin> {
  return new Promise((resolve, reject) => {
    const child = spawnCli("gsk", ["login", "--no-open"], GENSPARK_CLI_OPTIONS);
    let output = "";
    let settled = false;
    let finish = () => {};
    // Settle without waiting for "close", which may never come after a kill.
    const stop = () => {
      abandonCli(child);
      finish();
    };
    const lifetime = setTimeout(stop, LOGIN_LIFETIME_MS);
    const urlTimeout = setTimeout(stop, LOGIN_URL_TIMEOUT_MS);
    lifetime.unref();
    const done = new Promise<void>((exited) => {
      finish = () => {
        clearTimeout(lifetime);
        clearTimeout(urlTimeout);
        exited();
        if (!settled) {
          settled = true;
          reject(new Error("Genspark sign-in did not provide a login page."));
        }
      };
      child.once("error", finish);
      child.once("close", finish);
    });
    const read = (chunk: Buffer) => {
      if (settled) return;
      output = (output + chunk.toString("utf8")).slice(-4_000);
      // Wait for the end of the line so that a split chunk cannot cut the URL.
      const complete = output.slice(0, output.lastIndexOf("\n") + 1);
      const url = LOGIN_URL.exec(complete)?.[1];
      if (!url) return;
      settled = true;
      clearTimeout(urlTimeout);
      resolve({ url, cancel: stop, done });
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
  });
}

export function createGensparkAdapter(
  store: RelayStore,
  options: { run?: RunCli; startLogin?: () => Promise<GensparkLogin> } = {},
): CliUsageAdapter {
  const run = options.run ?? createCliRunner("gsk", GENSPARK_CLI_OPTIONS);
  const startLogin = options.startLogin ?? startGensparkLogin;
  // Only one sign-in process at a time, however often connect is pressed.
  let login: Promise<GensparkLogin> | null = null;

  const signIn = async (): Promise<ProviderConnectAction> => {
    if (!login) {
      const started = startLogin();
      login = started;
      const clear = () => {
        if (login === started) login = null;
      };
      started.then((value) => value.done.then(clear, clear), clear);
    }
    const { url } = await login;
    return { type: "open-url", url, label: "Gensparkで認証" };
  };

  return new CliUsageAdapter(store, {
    id: "genspark",
    displayName: "Genspark",
    read: (signal) => readGensparkUsage(run, signal),
    signIn,
    cancelSignIn: () => {
      const pending = login;
      login = null;
      void pending?.then((value) => value.cancel(), () => undefined);
    },
    installHint:
      "Genspark CLI（gsk）が見つかりません。npm install -g @genspark/cli を実行してから、RunMeterを再起動してください。",
  });
}
