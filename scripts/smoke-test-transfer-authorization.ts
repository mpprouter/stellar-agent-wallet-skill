import assert from "node:assert/strict";
import { Address, Contract, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { checkedTransferAuthorization } from "./src/stellar-signer.js";

// Public identifiers only. These checks construct unsigned XDR, with no RPC or wallet.
const payer = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
const recipient = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));
const asset = StrKey.encodeContract(Buffer.alloc(32, 3));
const op = new Contract(asset).call("transfer", Address.fromString(payer).toScVal(),
  Address.fromString(recipient).toScVal(), nativeToScVal(1n, {type: "i128"}));
const root = new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    op.body().invokeHostFunctionOp().hostFunction().invokeContract()
  ),
  subInvocations: [],
});
function entry(address: string, invocation: xdr.SorobanAuthorizedInvocation) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: Address.fromString(address).toScAddress(),
      nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: invocation,
  });
}
const approved = entry(payer, root);
assert.equal(checkedTransferAuthorization([approved], op, payer), approved);
assert.throws(() => checkedTransferAuthorization([], op, payer));
assert.throws(() => checkedTransferAuthorization([approved, approved], op, payer));
assert.throws(() => checkedTransferAuthorization([entry(recipient, root)], op, payer));
const nested = new xdr.SorobanAuthorizedInvocation({ function: root.function(), subInvocations: [root] });
assert.throws(() => checkedTransferAuthorization([entry(payer, nested)], op, payer));
const changed = new Contract(asset).call("transfer", Address.fromString(payer).toScVal(),
  Address.fromString(recipient).toScVal(), nativeToScVal(2n, {type: "i128"}));
assert.throws(() => checkedTransferAuthorization([approved], changed, payer));
console.log("Transfer authorization checks passed.");
