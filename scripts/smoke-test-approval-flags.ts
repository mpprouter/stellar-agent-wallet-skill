// Offline regression test: an explicit "no" on an approval switch must never
// be read as "yes". No network, no keys: only the argument parsers run.
//
// Usage:
//   ./node_modules/.bin/tsx scripts/smoke-test-approval-flags.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { takeSwitch, type SwitchValues } from "./src/cli-switch.js";
import { parseCmdArgs as parsePayPerCall } from "../skills/pay-per-call/args.js";
import { parseCmdArgs as parseSwap } from "../skills/check-balance/swap-xlm-to-usdc.js";
import { parseCmdArgs as parseSendPayment } from "../skills/send-payment/run.js";
import { parseCmdArgs as parseSendRaw } from "../skills/send-raw/run.js";
import { parseYes, confirmMainnetTrustline } from "../skills/check-balance/add-trustline.js";

const YES = ["--yes", "-y"] as const;

/** Parse argv with only the --yes switch; return [value, unconsumed tokens]. */
function helper(argv: string[]): [boolean | undefined, string[]] {
  const values: SwitchValues = new Map();
  const left: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const last = takeSwitch(argv, i, YES, values);
    if (last === undefined) left.push(argv[i]);
    else i = last;
  }
  return [values.get("--yes"), left];
}

// Helper rule.
assert.deepEqual(helper(["--yes"]), [true, []]);
assert.deepEqual(helper(["-y"]), [true, []]);
for (const w of ["true", "yes", "on", "TRUE", "Yes", "ON"]) {
  assert.deepEqual(helper(["--yes", w]), [true, []], w);
  assert.deepEqual(helper([`--yes=${w}`]), [true, []], w);
}
for (const w of ["false", "no", "off", "FALSE", "No", "Off"]) {
  assert.deepEqual(helper(["--yes", w]), [false, []], w);
  assert.deepEqual(helper(["-y", w]), [false, []], w);
  assert.deepEqual(helper([`--yes=${w}`]), [false, []], w);
}
assert.deepEqual(helper(["--yes=1"]), [true, []]);
assert.deepEqual(helper(["--yes=0"]), [false, []]);
assert.deepEqual(helper(["-y=0"]), [false, []]);
// Separated form never consumes digits or other words.
assert.deepEqual(helper(["--yes", "0"]), [true, ["0"]]);
assert.deepEqual(helper(["--yes", "1"]), [true, ["1"]]);
assert.deepEqual(helper(["--yes", "5"]), [true, ["5"]]);
assert.deepEqual(helper(["--yes", "y"]), [true, ["y"]]);
assert.deepEqual(helper(["--yes", "--json"]), [true, ["--json"]]);
assert.deepEqual(helper(["--json"]), [undefined, ["--json"]]);
assert.deepEqual(helper(["--yesterday"]), [undefined, ["--yesterday"]]);
for (const bad of ["--yes=maybe", "--yes=", "--yes=2", "-y=nope"]) {
  assert.throws(() => helper([bad]), /accepts true, yes, on, 1, false, no, off or 0/, bad);
}
// Conflicts, including across the two spellings.
for (const argv of [["--yes", "--yes", "false"], ["--yes=false", "-y"], ["-y", "no", "--yes=on"]]) {
  assert.throws(() => helper(argv), /given both as true and as false/, argv.join(" "));
}
// Repeating the same value is fine.
assert.deepEqual(helper(["--yes", "-y", "--yes=true"]), [true, []]);

// pay-per-call
const url = "https://apiserver.mpprouter.dev/v1/services/demo/run";
assert.equal(parsePayPerCall([url, "--yes"]).yes, true);
assert.equal(parsePayPerCall([url, "-y"]).yes, true);
assert.equal(parsePayPerCall([url, "--yes", "true"]).yes, true);
assert.equal(parsePayPerCall([url, "--yes", "false"]).yes, false);
assert.equal(parsePayPerCall([url, "--yes=false"]).yes, false);
assert.equal(parsePayPerCall([url]).yes, false);
{
  // "false" is consumed and cannot become the URL.
  const a = parsePayPerCall(["--yes", "false", url]);
  assert.equal(a.yes, false);
  assert.equal(a.url, url);
}
assert.throws(() => parsePayPerCall([url, "--yes=maybe"]));
assert.throws(() => parsePayPerCall([url, "--yes", "-y", "off"]));

// swap-xlm-to-usdc
assert.equal(parseSwap(["--xlm", "10", "--yes"]).yes, true);
assert.equal(parseSwap(["--xlm", "10", "-y"]).yes, true);
assert.equal(parseSwap(["--xlm", "10", "--yes", "true"]).yes, true);
assert.equal(parseSwap(["--xlm", "10", "--yes", "false"]).yes, false);
assert.equal(parseSwap(["--xlm", "10", "--yes=false"]).yes, false);
{
  // A numeric positional after a bare --yes stays the amount.
  const a = parseSwap(["--yes", "5"]);
  assert.equal(a.yes, true);
  assert.equal(a.mode, "xlm");
  assert.equal(a.amount, "5");
}
{
  const a = parseSwap(["--yes", "no", "5"]);
  assert.equal(a.yes, false);
  assert.equal(a.amount, "5");
}
assert.throws(() => parseSwap(["--xlm", "10", "--yes=maybe"]));
assert.throws(() => parseSwap(["--xlm", "10", "--yes=0", "-y"]));

// send-payment
const pay = ["--to", "GDEST", "--chain", "stellar", "--amount", "1.00", "--max-source", "2"];
assert.equal(parseSendPayment([...pay, "--yes"]).yes, true);
assert.equal(parseSendPayment([...pay, "-y"]).yes, true);
assert.equal(parseSendPayment([...pay, "--yes", "true"]).yes, true);
assert.equal(parseSendPayment([...pay, "--yes", "false"]).yes, false);
assert.equal(parseSendPayment([...pay, "--yes=false"]).yes, false);
assert.equal(parseSendPayment([...pay, "--yes", "0"]).yes, true);
assert.throws(() => parseSendPayment([...pay, "--yes=maybe"]));
assert.throws(() => parseSendPayment([...pay, "--yes", "-y", "false"]));

// send-raw keeps rejecting unknown tokens.
const raw = ["--to", "GDEST", "--amount", "1"];
assert.equal(parseSendRaw([...raw, "--yes"]).yes, true);
assert.equal(parseSendRaw([...raw, "--yes", "no"]).yes, false);
assert.equal(parseSendRaw([...raw, "--yes=off"]).yes, false);
assert.throws(() => parseSendRaw([...raw, "--yes", "0"]), /Unknown flag: 0/);
assert.throws(() => parseSendRaw([...raw, "--bogus"]), /Unknown flag/);
assert.throws(() => parseSendRaw([...raw, "--yes=maybe"]));

// CLI entry points that start on import (pay-per-call, onboard, bridge) and
// send-raw: a bad switch must stop the command before it loads a key. The
// secret file does not exist, so reaching the key loader would print a
// different error.
const missingSecret = join(tmpdir(), "approval-flags-no-such-secret");
for (const [script, args] of [
  ["skills/pay-per-call/run.ts", [url, "--yes=maybe"]],
  ["skills/onboard/run.ts", ["--setup", "--yes=maybe"]],
  ["skills/onboard/run.ts", ["--setup", "false", "--swap", "5"]],
  ["skills/onboard/run.ts", ["--i-know=nope"]],
  ["skills/bridge/run.ts", ["--chain", "base", "--amount", "1", "--my-address", "0x0", "--yes=maybe"]],
  ["skills/send-raw/run.ts", [...raw, "--yes=maybe"]],
  ["skills/check-balance/add-trustline.ts", ["--network", "pubnet", "--yes=maybe"]],
] as const) {
  const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args, "--secret-file", missingSecret], {
    cwd: join(dirname(fileURLToPath(import.meta.url)), ".."),
    env: { PATH: process.env.PATH ?? "", HOME: tmpdir() },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.notEqual(r.status, 0, `${script} ${args.join(" ")} should fail`);
  assert.match(r.stderr, /accepts true, yes, on, 1, false, no, off or 0|given both as true and as false/,
    `${script} ${args.join(" ")}: ${r.stderr}`);
  assert.doesNotMatch(r.stderr, new RegExp(missingSecret), `${script} reached the key loader`);
}

// add-trustline mainnet gate (1.8.18).
async function trustlineGate(): Promise<void> {
  assert.equal(parseYes([]), false);
  assert.equal(parseYes(["--yes"]), true);
  assert.equal(parseYes(["-y"]), true);
  for (const w of ["false", "no", "off"]) {
    assert.equal(parseYes(["--yes", w]), false, w);
    assert.equal(parseYes([`--yes=${w}`]), false, w);
  }
  assert.throws(() => parseYes(["--yes=maybe"]));
  assert.throws(() => parseYes(["--yes", "0"]), /Unknown argument: 0/);
  assert.throws(() => parseYes(["--force"]), /Unknown argument/);
  let asked = 0;
  const ask = (answer: string) => async () => { asked++; return answer; };
  assert.equal(await confirmMainnetTrustline(true, false, ask("no")), true);
  assert.equal(asked, 0, "--yes never asks");
  assert.equal(await confirmMainnetTrustline(false, false, ask("yes")), false);
  assert.equal(asked, 0, "no terminal: refused without asking");
  assert.equal(await confirmMainnetTrustline(false, true, ask(" YES ")), true);
  for (const a of ["", "y", "no", "yes please"]) {
    assert.equal(await confirmMainnetTrustline(false, true, ask(a)), false, a);
  }
}

trustlineGate().then(
  () => console.log("Approval flag checks passed."),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
