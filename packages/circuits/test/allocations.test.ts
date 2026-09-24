import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { buildPoseidon } from "circomlibjs";
import { addressToField, BN254_SCALAR_FIELD, MERKLE_CAPACITY, parseAllocation, parseField } from "@relief/shared";
import { allocationLeaf, allocationNullifier, buildAllocationTree, rootFromPath } from "../src/allocations.js";
import { generateFixture, parseSyntheticInput } from "../src/fixture.js";

const source = JSON.parse(await readFile(new URL("../fixtures/synthetic-allocations.json", import.meta.url), "utf8")) as unknown;
const vector = JSON.parse(await readFile(new URL("../test-vectors/poseidon-depth8.synthetic.json", import.meta.url), "utf8")) as {
  purpose: string; allocations: unknown[]; selectedIndex: number;
  expected: { leaves: string[]; nullifiers: string[]; root: string; pathElements: string[]; pathIndices: string[] };
};
const raw = parseSyntheticInput(source);
const BASE_Q = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;

test("shared Circom scalar r equals circomlibjs poseidon.F.p, not BN254 base q", async () => {
  const poseidon = await buildPoseidon();
  assert.equal(BN254_SCALAR_FIELD, 21888242871839275222246405745257275088548364400416034343698204186575808495617n);
  assert.equal(BN254_SCALAR_FIELD, poseidon.F.p);
  assert.notEqual(BN254_SCALAR_FIELD, BASE_Q);
});

test("same synthetic input yields frozen Poseidon leaves, nullifiers, root and path", async () => {
  assert.equal(vector.purpose, "synthetic-test-only");
  assert.deepEqual(vector.allocations, raw);
  const first = await buildAllocationTree(raw);
  const second = await buildAllocationTree(raw);
  assert.deepEqual(first.leaves.map(String), vector.expected.leaves);
  assert.deepEqual(second.leaves, first.leaves);
  assert.equal(String(first.root), vector.expected.root);
  assert.equal(second.root, first.root);
  assert.deepEqual(first.pathFor(vector.selectedIndex).pathElements.map(String), vector.expected.pathElements);
  assert.deepEqual(first.pathFor(vector.selectedIndex).pathIndices.map(String), vector.expected.pathIndices);
  assert.equal(await rootFromPath(BigInt(vector.expected.leaves[vector.selectedIndex]), {
    pathElements: vector.expected.pathElements.map(BigInt), pathIndices: vector.expected.pathIndices.map(BigInt),
  }), BigInt(vector.expected.root));
  assert.deepEqual(await Promise.all(first.allocations.map(async (allocation) => String(await allocationNullifier(allocation)))), vector.expected.nullifiers);
});

test("changing any one of six allocation fields changes the leaf", async () => {
  const allocation = parseAllocation(raw[0]);
  const leaf = await allocationLeaf(allocation);
  const changed = [
    { ...allocation, identitySecret: allocation.identitySecret + 1n },
    { ...allocation, campaignId: allocation.campaignId + 1n },
    { ...allocation, payoutAddress: "0x00000000000000000000000000000000000000A2" as const },
    { ...allocation, maxAmount: allocation.maxAmount + 1n },
    { ...allocation, allocationId: allocation.allocationId + 1n },
    { ...allocation, randomSalt: allocation.randomSalt + 1n },
  ];
  for (const item of changed) assert.notEqual(await allocationLeaf(item), leaf);
});

test("valid Merkle path reconstructs root; wrong path, bit or leaf does not", async () => {
  const tree = await buildAllocationTree(raw);
  for (let index = 0; index < raw.length; index++) {
    assert.equal(await rootFromPath(tree.leaves[index], tree.pathFor(index)), tree.root);
  }
  const path = tree.pathFor(0);
  assert.notEqual(await rootFromPath(tree.leaves[0] + 1n, path), tree.root);
  assert.notEqual(await rootFromPath(tree.leaves[0], { pathElements: [path.pathElements[0] + 1n, ...path.pathElements.slice(1)], pathIndices: path.pathIndices }), tree.root);
  assert.notEqual(await rootFromPath(tree.leaves[0], { pathElements: path.pathElements, pathIndices: [1n, ...path.pathIndices.slice(1)] }), tree.root);
  await assert.rejects(rootFromPath(tree.leaves[0], { pathElements: path.pathElements.slice(1), pathIndices: path.pathIndices }));
});

test("address encoding is unsigned 160-bit big-endian, never a JS number", () => {
  assert.equal(addressToField("0x00000000000000000000000000000000000000A1"), 161n);
  assert.equal(addressToField("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"), (1n << 160n) - 1n);
  assert.throws(() => addressToField("0x1"));
  assert.throws(() => addressToField("0x0000000000000000000000000000000000000000"));
  assert.throws(() => parseField(7, "campaignId"));
});

test("BN254 boundaries, 64-bit amount bound and extra PII keys are rejected", () => {
  assert.equal(parseField(BN254_SCALAR_FIELD - 1n, "x"), BN254_SCALAR_FIELD - 1n);
  for (const value of [BN254_SCALAR_FIELD, BN254_SCALAR_FIELD + 1n, BASE_Q - 1n, BASE_Q, -1n, "01", "1e3", 1]) {
    assert.throws(() => parseField(value, "x"));
  }
  const allocation = raw[0] as Record<string, unknown>;
  assert.throws(() => parseAllocation({ ...allocation, identitySecret: BN254_SCALAR_FIELD.toString() }));
  assert.equal(parseAllocation({ ...allocation, maxAmount: ((1n << 64n) - 1n).toString() }).maxAmount, (1n << 64n) - 1n);
  assert.throws(() => parseAllocation({ ...allocation, maxAmount: (1n << 64n).toString() }));
  assert.throws(() => parseAllocation({ ...allocation, fullName: "Synthetic Person" }));
});

test("different allocation ID changes nullifier", async () => {
  const allocation = parseAllocation(raw[0]);
  assert.notEqual(await allocationNullifier(allocation), await allocationNullifier({ ...allocation, allocationId: allocation.allocationId + 1n }));
});

test("fixed depth tree accepts 256 allocations and rejects 257, mixed campaigns and duplicate IDs", async () => {
  const sample = raw[0] as Record<string, string>;
  const full = Array.from({ length: MERKLE_CAPACITY }, (_, index) => ({ ...sample, allocationId: String(index + 1) }));
  const tree = await buildAllocationTree(full);
  assert.equal(tree.leaves.length, MERKLE_CAPACITY);
  assert.equal((await rootFromPath(tree.leaves[255], tree.pathFor(255))).toString(), tree.root.toString());
  await assert.rejects(buildAllocationTree([...full, sample]));
  await assert.rejects(buildAllocationTree([sample, { ...sample, campaignId: "8", allocationId: "2" }]));
  await assert.rejects(buildAllocationTree([sample, sample]));
});

test("public fixture exposes root only, excludes secret, salt and proof path", async () => {
  const fixture = await generateFixture(source, 0);
  assert.deepEqual(Object.keys(fixture.publicOutput).sort(), ["allocationCount", "campaignId", "merkleDepth", "root", "schema"]);
  const publicText = JSON.stringify(fixture.publicOutput);
  assert.equal(/identitySecret|randomSalt|pathElements|pathIndices|maxAmount|payoutAddress/.test(publicText), false);
  assert.equal(fixture.publicOutput.root, vector.expected.root);
  assert.equal(fixture.privateOutput.allocation.identitySecret, (raw[0] as Record<string, string>).identitySecret);
  assert.equal(fixture.privateOutput.pathElements.length, 8);
  assert.throws(() => parseSyntheticInput({ purpose: "production", allocations: raw }));
  assert.throws(() => parseSyntheticInput({ purpose: "synthetic-test-only", allocations: raw, name: "extra" }));
});
