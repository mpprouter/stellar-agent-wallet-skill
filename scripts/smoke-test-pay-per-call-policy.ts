import assert from "node:assert/strict";
import { trustedJobTarget, unattendedMode, validateUnattendedPayment } from "./src/pay-per-call-policy.js";

const paid = "https://apiserver.mpprouter.dev/v1/services/demo/run";
const path = "/v1/services/demo/jobs/job-1";
assert.equal(trustedJobTarget(paid, path, "job-1").id, "job-1");
for (const url of ["https://example.org" + path, "http://apiserver.mpprouter.dev" + path,
  "/v1/services/other/jobs/job-1", path + "?next=x", path + "/challenge"]) {
  assert.throws(() => trustedJobTarget(paid, url, "job-1"));
}
assert.throws(() => trustedJobTarget("https://example.org/run", path, null));
assert.throws(() => trustedJobTarget(paid, path, "other"));
const challenge = { payTo: "recipient", asset: "USDC-contract", amount: "1" };
const args = { expectPayTo: challenge.payTo, expectAsset: challenge.asset, expectAmountUsdc: "0.0000001" };
validateUnattendedPayment(challenge, args);
for (const invalid of [{expectPayTo: ""}, {expectAsset: ""}, {expectAmountUsdc: ""},
  {expectPayTo: "another"}, {expectAsset: "other"}, {expectAmountUsdc: "0.0000002"},
  {expectAmountUsdc: "0.0000001x"}, {expectAmountTolerance: 0.01}]) {
  assert.throws(() => validateUnattendedPayment(challenge, {...args, ...invalid}));
}

assert.equal(unattendedMode(1, true), "--yes");
assert.equal(unattendedMode(1, false, 1), "--max-auto");
assert.equal(unattendedMode(1, false), undefined);
assert.equal(unattendedMode(1.01, true, 1), undefined);
assert.equal(unattendedMode(5.01, true), undefined);
assert.equal(unattendedMode(NaN, true), undefined);
assert.equal(unattendedMode(0, true), undefined);
console.log("Pay-per-call policy checks passed.");
