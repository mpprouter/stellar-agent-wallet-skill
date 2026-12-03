import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSecretWithSourceFromBase, secretFileCandidates, ownedSecretPath } from "./src/secret.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "key-choice-"));
const read = (secretFile: string) => loadSecretWithSourceFromBase({secretFileExplicit: true, secretFile});
try {
  const file = path.join(tmp, ".stellar-secret");
  const env = path.join(tmp, ".env.prod");
  const marker = "S" + "A".repeat(55);
  fs.writeFileSync(env, "STELLAR_SECRET=" + marker, {mode: 0o600});
  assert.throws(() => read(file), {code: "ENOENT"});
  assert.equal(read(env).source.kind, "env");
  assert.deepEqual(secretFileCandidates(file), [file, ownedSecretPath()]);
  fs.writeFileSync(file, marker, {mode: 0o600});
  assert.equal(read(file).source.path, file);
  fs.chmodSync(file, 0o644);
  assert.throws(() => read(file), /owner-only/);
  fs.symlinkSync(env, path.join(tmp, "link"));
  assert.throws(() => read(path.join(tmp, "link")));
  console.log("Exact key selection checks passed.");
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
