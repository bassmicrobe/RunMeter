import assert from "node:assert/strict";
import test from "node:test";

import { createGensparkAdapter, parseGensparkAccount } from "../adapters/genspark.ts";
import { RelayStore } from "../storage.ts";

test("Genspark keeps only plan and balance", () => {
  const stdout = JSON.stringify({
    status: "ok",
    data: { email: "dummy-email-field", name: "n", cogen_id: "c", plan_display: "Plus", credit_balance: 9234 },
  });
  assert.deepEqual(parseGensparkAccount(stdout), { balance: 9234, planType: "Plus" });
  assert.equal(parseGensparkAccount('{"data":{}}'), null);
});

test("Genspark sign-in starts one login and stops it on disconnect", async (t) => {
  const store = new RelayStore(":memory:");
  t.after(() => store.close());
  let starts = 0;
  let cancels = 0;
  let hang = false;
  let readSignal: AbortSignal | undefined;
  const signedOut = { code: 1, stdout: "", stderr: "[ERROR] API key is required." };
  const adapter = createGensparkAdapter(store, {
    run: (_args, options) => {
      readSignal = options?.signal;
      if (!hang) return Promise.resolve(signedOut);
      return new Promise((resolve) => {
        options?.signal?.addEventListener("abort", () => resolve(signedOut));
      });
    },
    startLogin: async () => {
      starts += 1;
      return {
        url: "https://www.genspark.ai/api/cli_auth/verify?code=test",
        cancel: () => { cancels += 1; },
        done: new Promise<void>(() => undefined),
      };
    },
  });

  const first = await adapter.connect({});
  await adapter.connect({});
  assert.equal(first.kind === "action-required" && first.action.type, "open-url");
  assert.equal(starts, 1);

  hang = true;
  const reading = adapter.refresh();
  await new Promise((resolve) => setImmediate(resolve));
  await adapter.disconnect();
  await reading;
  assert.equal(readSignal?.aborted, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancels, 1);
});
