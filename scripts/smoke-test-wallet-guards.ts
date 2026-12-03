import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { auditGitignore } from "./src/wallet-gitignore.js";
import { assertQuotedRoute, canFundWithoutPrompt } from "../skills/send-payment/run.js";

assert.equal(canFundWithoutPrompt("1", {yes:true}), false);
assert.equal(canFundWithoutPrompt("1", {yes:false, maxSource:"1"}), false);
assert.equal(canFundWithoutPrompt("5.1", {yes:true, maxSource:"6"}), false);
assert.equal(canFundWithoutPrompt("2.01", {yes:true, maxSource:"2"}), false);
assert.equal(canFundWithoutPrompt("1.05", {yes:true, maxSource:"1.05"}), true);
const requested = { to: "recipient", chain: "stellar" as const, chainId: 1500,
  token: "USDC" as const, tokenAddress: "asset", amount: "1.00", memo: "order" };
const quote = { id:"order", appId:"rozoAgent", status:"pending", type:"exactOut", createdAt:"", expiresAt:"",
  destination:{receiverAddress:"recipient", receiverMemo:"order", chainId:1500, tokenSymbol:"USDC", amount:"1"},
  source:{receiverAddress:"deposit", chainId:1500, tokenSymbol:"USDC", amount:"1.01"} };
assertQuotedRoute(quote, requested);
for (const diff of [{receiverAddress:"different"}, {receiverMemo:""}, {amount:"2"}, {chainId:1}, {tokenSymbol:"USDT"}]) {
  assert.throws(() => assertQuotedRoute({...quote,destination:{...quote.destination,...diff}},requested));
}
const dir = mkdtempSync(join(tmpdir(), "wallet-ignore-"));
try {
  execFileSync("git", ["-c","core.hooksPath=/dev/null","init","--quiet",dir]);
  const file = join(dir, ".env.prod");
  writeFileSync(file,"fixture only");
  const source = {path:file, kind:"env" as const};
  writeFileSync(join(dir,".gitignore"),".env.example\n");
  assert.ok(auditGitignore(source).unignored.includes(file));
  writeFileSync(join(dir,".gitignore"),".env*\n!.env.prod\n");
  assert.ok(auditGitignore(source).unignored.includes(file));
  writeFileSync(join(dir,".gitignore"),".env*\n");
  assert.deepEqual(auditGitignore(source).unignored,[]);
  execFileSync("git",["-c","core.hooksPath=/dev/null","-c","core.fsmonitor=false","-C",dir,"add","-f","--",".env.prod"]);
  assert.ok(auditGitignore(source).unignored.includes(file));
  console.log("Funding and Git ignore guards passed.");
} finally {
  rmSync(dir,{recursive:true,force:true});
}
