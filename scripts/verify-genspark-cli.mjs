// CI check: the installed gsk starts through the Relay's runner (on Windows,
// behind an npm .cmd shim) and a machine without a sign-in is reported as such.
// Run with GSK_CONFIG pointing at a file that does not exist.
import { createCliRunner } from "../relay/adapters/cli-runner.ts";
import { GENSPARK_CLI_OPTIONS, readGensparkUsage } from "../relay/adapters/genspark.ts";

if (!process.env.GSK_CONFIG) throw new Error("Set GSK_CONFIG so that no real sign-in is read.");
const result = await readGensparkUsage(createCliRunner("gsk", GENSPARK_CLI_OPTIONS));
// Only the kind is printed; CLI output never reaches the log.
if (result.kind !== "signed-out") throw new Error(`Expected signed-out, got ${result.kind}.`);
console.log("gsk started and reported signed-out.");
