import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { BN254_SCALAR_FIELD, PUBLIC_SIGNAL_ORDER } from "@relief/shared";
import { syntheticProofInput, validateProofInput } from "../src/proof-input.js";

const root = resolve(import.meta.dirname, "..");
const snarkjs = resolve(root, "../../node_modules/snarkjs/cli.js");
const wasm = resolve(root, "build/relief_allocation_js/relief_allocation.wasm");
const vkey = resolve(root, "verification_key.json");
const proof = resolve(root, "test-vectors/proof.synthetic.json");
const actualPublic = JSON.parse(readFileSync(resolve(root, "test-vectors/public.synthetic.json"), "utf8")) as string[];
const synthetic = JSON.parse(readFileSync(resolve(root, "fixtures/synthetic-allocations.json"), "utf8")) as unknown;
const scratch = resolve(root, "build/phase5/negative-tests");
mkdirSync(scratch, { recursive: true });

function cli(args: string[]): boolean {
  try {
    execFileSync(process.execPath, [snarkjs, ...args], { cwd: root, stdio: "pipe", timeout: 30_000 });
    return true;
  } catch { return false; }
}

function witness(input: Record<string, string | string[]>, name: string): boolean {
  const inputPath = resolve(scratch, `${name}.json`);
  const witnessPath = resolve(scratch, `${name}.wtns`);
  writeFileSync(inputPath, JSON.stringify(input), { mode: 0o600 });
  return cli(["wtns", "calculate", wasm, inputPath, witnessPath]);
}

test("synthetic witness matches frozen Phase 4 vector and exactly seven ordered public signals", async () => {
  const input = await syntheticProofInput(synthetic);
  const expected = PUBLIC_SIGNAL_ORDER.map((name) => input[name]);
  assert.equal(actualPublic.length, 7);
  assert.deepEqual(actualPublic, expected);
  assert.equal(actualPublic[0], "13054621637073266538107495142418473609218132266834316928191913735814271748670");
  assert.equal(actualPublic[6], "13393260613965634811148778268622699392795279348902539832091659180283196707534");
  assert.equal(witness(input, "valid"), true);
  assert.equal(cli(["wtns", "check", resolve(root, "build/relief_allocation.r1cs"), resolve(scratch, "valid.wtns")]), true);
  assert.equal(cli(["groth16", "verify", vkey, resolve(root, "test-vectors/public.synthetic.json"), proof]), true);
});

test("each mutated public signal invalidates the same Groth16 proof", () => {
  for (let i = 0; i < PUBLIC_SIGNAL_ORDER.length; i++) {
    const signals = [...actualPublic];
    signals[i] = (BigInt(signals[i]) + 1n).toString();
    const path = resolve(scratch, `mutated-public-${i}.json`);
    writeFileSync(path, JSON.stringify(signals));
    assert.equal(cli(["groth16", "verify", vkey, path, proof]), false, PUBLIC_SIGNAL_ORDER[i]);
  }
});

test("invalid private data, Merkle paths, bounds and derived public values fail witness generation", async () => {
  const valid = await syntheticProofInput(synthetic);
  const cases: Record<string, (value: Record<string, string | string[]>) => void> = {
    wrongRoot: (v) => { v.beneficiaryRoot = (BigInt(v.beneficiaryRoot as string) + 1n).toString(); },
    wrongCampaign: (v) => { v.campaignId = "8"; },
    wrongPayout: (v) => { v.payoutAddressAsField = "162"; },
    wrongAllocation: (v) => { v.allocationId = "1002"; },
    wrongNullifier: (v) => { v.nullifier = "123"; },
    wrongSecret: (v) => { v.identitySecret = "10102"; },
    wrongSalt: (v) => { v.randomSalt = "71002"; },
    wrongPathElement: (v) => { (v.pathElements as string[])[0] = "123"; },
    wrongPathIndex: (v) => { (v.pathIndices as string[])[0] = "1"; },
    nonBooleanPathIndex: (v) => { (v.pathIndices as string[])[0] = "2"; },
    zeroAmount: (v) => { v.amount = "0"; },
    overMax: (v) => { v.amount = "500000001"; },
    amountOver64: (v) => { v.amount = (1n << 64n).toString(); },
    maxOver64: (v) => { v.maxAmount = (1n << 64n).toString(); },
    zeroSecret: (v) => { v.identitySecret = "0"; },
    zeroSalt: (v) => { v.randomSalt = "0"; },
    zeroAllocation: (v) => { v.allocationId = "0"; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const input = structuredClone(valid);
    mutate(input);
    assert.equal(witness(input, name), false, name);
  }
  const equalMax = structuredClone(valid);
  equalMax.amount = equalMax.maxAmount;
  assert.equal(witness(equalMax, "amount-equals-max"), true);

  const boundarySynthetic = structuredClone(synthetic) as { allocations: { maxAmount: string }[] };
  boundarySynthetic.allocations[0].maxAmount = ((1n << 64n) - 1n).toString();
  const largest = await syntheticProofInput(boundarySynthetic);
  largest.amount = largest.maxAmount;
  assert.equal(witness(largest, "largest-64-bit-amount"), true);
});

test("external input validator rejects r and higher signals before Circom modulo reduction", async () => {
  const valid = await syntheticProofInput(synthetic);
  for (const name of PUBLIC_SIGNAL_ORDER) {
    for (const invalid of [BN254_SCALAR_FIELD, BN254_SCALAR_FIELD + 1n]) {
      const input = { ...valid, [name]: invalid.toString() };
      assert.throws(() => validateProofInput(input), RangeError, name);
    }
  }
  assert.doesNotThrow(() => validateProofInput(valid));
});
