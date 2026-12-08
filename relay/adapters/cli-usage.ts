import type {
  ProviderAdapter,
  ProviderConnectAction,
  ProviderConnectRequest,
  ProviderConnectResult,
  ProviderSnapshot,
  UsageWindow,
} from "../core/types.ts";
import type { RelayStore } from "../storage.ts";

const CACHE_MS = 5 * 60_000;
// While the user is signing in, the Web page polls every few seconds.
const CONNECTING_RETRY_MS = 5_000;

export type CliUsageResult =
  | { kind: "ok"; windows: UsageWindow[]; planType?: string }
  | { kind: "not-installed" }
  | { kind: "signed-out" }
  | { kind: "unavailable" };

export interface CliUsageOptions {
  id: "antigravity" | "genspark";
  displayName: string;
  /** Runs the official CLI. Must not read or return credentials. */
  read(): Promise<CliUsageResult>;
  signIn(): Promise<ProviderConnectAction>;
  cancelSignIn?(): void;
  installHint: string;
  now?: () => number;
}

export class CliUsageAdapter implements ProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities = {
    connect: true,
    disconnect: true,
    refresh: true,
    ingest: false,
  } as const;

  readonly #store: RelayStore;
  readonly #options: CliUsageOptions;
  readonly #now: () => number;
  #attached: boolean;
  #generation = 0;
  #lastReadAt: number | null = null;
  #inFlight: { generation: number; promise: Promise<ProviderSnapshot> } | null = null;

  constructor(store: RelayStore, options: CliUsageOptions) {
    this.id = options.id;
    this.displayName = options.displayName;
    this.#store = store;
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#attached = store.getProviderSnapshot(options.id)?.metadata?.attached === true;
  }

  /**
   * Returns the stored value at once and reads again in the background when it
   * is old: a CLI can take longer than the dashboard waits for a snapshot.
   */
  async getStatus(): Promise<ProviderSnapshot> {
    if (!this.#attached) return this.#disconnectedSnapshot();
    const current = this.#currentSnapshot();
    const maximumAge = current.status === "connecting" ? CONNECTING_RETRY_MS : CACHE_MS;
    const fresh = this.#lastReadAt !== null && this.#now() - this.#lastReadAt < maximumAge;
    if (!fresh) void this.refresh().catch(() => undefined);
    return current;
  }

  async refresh(): Promise<ProviderSnapshot> {
    if (!this.#attached) return this.#disconnectedSnapshot();
    const generation = this.#generation;
    if (this.#inFlight?.generation === generation) return this.#inFlight.promise;
    const operation = {
      generation,
      promise: this.#read().then((result) =>
        generation === this.#generation ? this.#apply(result) : this.#currentSnapshot(),
      ),
    };
    this.#inFlight = operation;
    try {
      return await operation.promise;
    } finally {
      if (this.#inFlight === operation) this.#inFlight = null;
    }
  }

  async connect(_request: ProviderConnectRequest): Promise<ProviderConnectResult> {
    const generation = ++this.#generation;
    this.#attached = true;
    this.#lastReadAt = null;
    const result = await this.#read();
    if (generation !== this.#generation) return this.#cancelled();

    if (result.kind === "not-installed") {
      this.#attached = false;
      const snapshot = this.#disconnectedSnapshot();
      this.#store.saveProviderSnapshot(snapshot);
      return {
        kind: "unsupported",
        code: `${this.id}_not_installed`,
        message: this.#options.installHint,
        snapshot,
      };
    }

    const snapshot = this.#apply(result);
    if (result.kind === "ok") return { kind: "connected", snapshot };
    if (result.kind === "unavailable") {
      return {
        kind: "unsupported",
        code: `${this.id}_unavailable`,
        message: this.#unavailableMessage(),
        snapshot,
      };
    }
    try {
      const action = await this.#options.signIn();
      if (generation !== this.#generation) return this.#cancelled();
      return { kind: "action-required", action, snapshot };
    } catch {
      return {
        kind: "unsupported",
        code: `${this.id}_sign_in_failed`,
        message: `${this.displayName}の認証を開始できませんでした。CLIを最新にして、もう一度お試しください。`,
        snapshot,
      };
    }
  }

  async disconnect(): Promise<void> {
    // Detach only. The CLI stays signed in for its other uses.
    this.#generation += 1;
    this.#attached = false;
    this.#lastReadAt = null;
    this.#options.cancelSignIn?.();
    this.#store.saveProviderSnapshot(this.#disconnectedSnapshot());
  }

  async dispose(): Promise<void> {
    this.#generation += 1;
    this.#options.cancelSignIn?.();
  }

  async #read(): Promise<CliUsageResult> {
    try {
      return await this.#options.read();
    } catch {
      return { kind: "unavailable" };
    }
  }

  #apply(result: CliUsageResult): ProviderSnapshot {
    this.#lastReadAt = this.#now();
    const previous = this.#store.getProviderSnapshot(this.id);
    let snapshot: ProviderSnapshot;
    if (result.kind === "ok") {
      snapshot = {
        providerId: this.id,
        displayName: this.displayName,
        status: "connected",
        ingestion: "poll",
        updatedAt: new Date(this.#now()).toISOString(),
        windows: result.windows,
        dailyUsage: [],
        metadata: { attached: true, ...(result.planType ? { planType: result.planType } : {}) },
      };
    } else {
      const hasValues = (previous?.windows.length ?? 0) > 0;
      const message =
        result.kind === "signed-out"
          ? `${this.displayName}にログインしていません。接続画面からもう一度認証してください。`
          : result.kind === "not-installed"
            ? this.#options.installHint
            : this.#unavailableMessage();
      snapshot = {
        ...this.#disconnectedSnapshot(),
        ...(hasValues && previous
          ? { windows: previous.windows, updatedAt: previous.updatedAt, ingestion: "poll" as const }
          : {}),
        status: hasValues ? "degraded" : result.kind === "signed-out" ? "connecting" : "error",
        metadata: { attached: true },
        ...(hasValues || result.kind !== "signed-out"
          ? { error: { code: `${this.id}_${result.kind.replace("-", "_")}`, message } }
          : {}),
      };
    }
    this.#store.saveProviderSnapshot(snapshot);
    return snapshot;
  }

  #unavailableMessage(): string {
    return `${this.displayName}の残量を取得できませんでした。CLIのログイン状態と版を確認してください。`;
  }

  #currentSnapshot(): ProviderSnapshot {
    return this.#store.getProviderSnapshot(this.id) ?? this.#disconnectedSnapshot();
  }

  #disconnectedSnapshot(): ProviderSnapshot {
    return {
      providerId: this.id,
      displayName: this.displayName,
      status: "disconnected",
      ingestion: "none",
      updatedAt: null,
      windows: [],
      dailyUsage: [],
      metadata: { attached: false },
    };
  }

  #cancelled(): ProviderConnectResult {
    return {
      kind: "unsupported",
      code: "connection_cancelled",
      message: `${this.displayName}の接続操作を取り消しました。`,
      snapshot: this.#currentSnapshot(),
    };
  }
}
