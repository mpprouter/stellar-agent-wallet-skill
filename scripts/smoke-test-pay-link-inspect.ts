// Smoke test for the pay-link URL whitelist and the three inspector
// normalisers. Fixture-driven: no network, no wallet, no signing.
// Excluded from builds via the smoke-test-* prefix filter in plugin/build-lib.mjs.

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveLink, UnsupportedLinkError } from "./src/pay-link/url.js";
import { loadFixture, normaliseFor } from "./src/pay-link/inspectors.js";
import type { UnifiedInspection } from "./src/pay-link/types.js";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "smoke-test-fixtures", "pay-link");

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) { console.error("FAIL:", msg); failures++; }
  else console.log("  ok:", msg);
}

function refuses(url: string, why: string) {
  try {
    resolveLink(url);
    console.error("FAIL:", `${why} — should have been refused`);
    failures++;
  } catch (e) {
    assert(e instanceof UnsupportedLinkError, why);
  }
}

console.log("URL whitelist — accepted shapes");
assert(resolveLink("https://payments.coinbase.com/payment-links/pl_abc123").provider === "coinbase", "coinbase legacy payment-link");
assert(resolveLink("https://payments.coinbase.com/payment-sessions/paymentSession_xyz").provider === "coinbase", "coinbase v3 payment-session");
assert(resolveLink("https://crypto.stripe.com/pay/cs_test_abc").provider === "stripe-crypto", "stripe crypto payin");
const rozo = resolveLink("https://invoice.rozo.ai/checkout?id=pay_abc123");
assert(rozo.provider === "rozo-intent" && rozo.reference === "pay_abc123", "rozo intent checkout + id extracted");
assert(resolveLink("https://pay.mugglepay.com/checkout?id=pay_abc123").provider === "rozo-intent", "mugglepay brand prefix is the same Rozo intent");

console.log("URL whitelist — refusals (no generic fetcher)");
refuses("https://evil.example.com/pay/123", "arbitrary host refused");
refuses("http://payments.coinbase.com/payment-links/pl_abc", "plain http refused");
refuses("https://payments.coinbase.com/other/pl_abc", "right host, wrong path refused");
refuses("https://invoice.rozo.ai/checkout", "rozo checkout without ?id refused");
refuses("https://user:pw@crypto.stripe.com/pay/cs_abc", "embedded credentials refused");
refuses("not-a-url", "non-URL refused");
refuses("https://payments.coinbase.com.evil.tld/payment-links/pl_abc", "lookalike suffix host refused");
refuses("https://payments.coinbase.com:444/payment-links/pl_abc", "non-default port on a whitelisted host refused");

console.log("URL canonicalisation — cosmetic variants are the same invoice");
const c1 = resolveLink("https://payments.coinbase.com/payment-links/pl_abc123");
const c2 = resolveLink("https://payments.coinbase.com/payment-links/pl_abc123#tracking");
const c3 = resolveLink("https://payments.coinbase.com/payment-links/pl_abc123?utm_source=x");
const c4 = resolveLink("https://payments.coinbase.com/payment-links/pl_abc123/");
assert(new Set([c1.url, c2.url, c3.url, c4.url]).size === 1, "fragment, tracking query and trailing slash all canonicalise to one URL");
assert(new Set([c1.canonicalKey, c2.canonicalKey, c3.canonicalKey, c4.canonicalKey]).size === 1, "…and to one idempotency key, so a variant URL cannot buy a second payment");
const r1 = resolveLink("https://invoice.rozo.ai/checkout?id=pay_abc123");
const r2 = resolveLink("https://invoice.rozo.ai/checkout?utm=abc&id=pay_abc123#f");
assert(r1.url === r2.url && r1.canonicalKey === r2.canonicalKey, "rozo keeps only ?id=, drops fragment and extra params");
assert(r1.canonicalKey === "rozo-intent:pay_abc123", "canonical key is provider:reference, not a URL string");
assert(resolveLink("https://payments.coinbase.com/payment-links/pl_OTHER").canonicalKey !== c1.canonicalKey, "different invoices keep different keys");

console.log("Unified shape — every provider produces the same keys");
const KEYS = [
  "provider", "url", "reference", "canonical_key", "merchant", "amount", "currency", "rails",
  "expires_at", "quote_expires_at", "fulfillment_status", "fees", "risks",
  "inspected_at", "raw",
];
function load(provider: any, file: string, url: string, ref: string): UnifiedInspection {
  return normaliseFor(provider, loadFixture(join(FIX, file)), url, ref);
}
const cb = load("coinbase", "coinbase-payable.json", "https://payments.coinbase.com/payment-links/pl_abc", "pl_abc");
for (const rails of [undefined, null, {}, []]) {
  const invoice = normaliseFor("coinbase", {derived: {rails}}, "u", "pl_fixture");
  assert(invoice.rails.length === 0 && invoice.risks.some(r => r.code === "no_rails"),
    "absent, empty or malformed Coinbase rails stay unknown");
}
const st = load("stripe-crypto", "stripe-payable.json", "https://crypto.stripe.com/pay/cs_abc", "cs_abc");
const rz = load("rozo-intent", "rozo-unpaid.json", "https://invoice.rozo.ai/checkout?id=pay_abc123", "pay_abc123");

for (const [name, ins] of [["coinbase", cb], ["stripe", st], ["rozo", rz]] as const) {
  const keys = Object.keys(ins).sort();
  assert(KEYS.slice().sort().join(",") === keys.join(","), `${name} has exactly the unified key set`);
  assert(
    ["platform", "rail", "bridge", "network", "total"].every((k) => k in (ins.fees as any)),
    `${name} carries the five-line fee breakdown`,
  );
}

console.log("Status mapping");
assert(cb.fulfillment_status === "payable", "coinbase CREATED + payable → payable");
assert(load("coinbase", "coinbase-used.json", "u", "u").fulfillment_status === "used", "coinbase used link → used");
assert(load("coinbase", "coinbase-captured.json", "u", "u").fulfillment_status === "paid", "coinbase CAPTURE_SUCCEEDED → paid (only capture counts)");
const sessionStatus = (derived: object, protocolVersion?: string, reference = "paymentSession_fixture") =>
  normaliseFor("coinbase", {protocolVersion, derived}, "u", reference).fulfillment_status;
for (const status of [undefined, "NEW_STATUS", "PAYMENT_SESSION_STATUS_AUTHORIZATION_ACCEPTED"]) {
  assert(sessionStatus({status, payable: true}) === "unknown", "v3 link requires a known payable session state");
  assert(sessionStatus({status, payable: true}, "v3", "pl_fixture") === "unknown", "v3 metadata requires a known payable state");
}
assert(sessionStatus({status: "PAYMENT_SESSION_STATUS_CREATED", payable: false}) === "unknown", "explicit refusal overrides CREATED");
assert(sessionStatus({payable: true}, "legacy", "pl_fixture") === "payable", "legacy link keeps its payable flag");
assert(sessionStatus({used: true, payable: true}, "legacy", "pl_fixture") === "used", "legacy used state overrides its payable flag");
assert(st.fulfillment_status === "payable", "stripe requires_payment + payable → payable");
assert(load("stripe-crypto", "stripe-expired.json", "u", "u").fulfillment_status === "expired", "stripe expired → expired");
assert(rz.fulfillment_status === "payable", "rozo payment_unpaid → payable");
assert(load("rozo-intent", "rozo-completed.json", "u", "u").fulfillment_status === "paid", "rozo payment_completed → paid");

console.log("Field mapping");
assert(cb.amount === "20.00" && cb.currency === "USD", "coinbase fiat amount + currency");
assert(cb.merchant.verified === false, "coinbase asserts no merchant verification → verified false");
assert(st.merchant.verified === true, "stripe merchantVerified honoured");
assert(rz.amount === "5.00" && rz.currency === "USD", "rozo destination amount + display currency");
assert(rz.rails[0].deposit_address?.startsWith("GDK3AV") === true && rz.rails[0].deposit_memo === "9931", "rozo deposit address + memo land on the rail");
assert(rz.fees.total === "0.01" && rz.fees.platform === null, "rozo blended fee goes to total; unknown components stay null, not 0");

console.log("Risk surfacing");
assert(cb.risks.some((r) => r.code === "unverified_merchant"), "unverified merchant is flagged");
const bl = load("stripe-crypto", "stripe-blacklisted.json", "u", "u");
assert(bl.risks.some((r) => r.code === "blacklisted_address" && r.severity === "high"), "blacklisted deposit address flagged at inspect time");
assert(!JSON.stringify(bl.risks).includes("0x5772FBe7a7817ef7F586215CA8b23b8dD22C8897"), "blacklist risk message masks the address");

if (failures) { console.error(`\n${failures} failure(s)`); process.exit(1); }
console.log("\nAll pay-link inspect checks passed.");
