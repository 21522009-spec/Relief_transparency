import { MERKLE_DEPTH, type SerializedAllocation } from "@relief/shared";
import { allocationNullifier, buildAllocationTree } from "./allocations.js";

export const SYNTHETIC_PURPOSE = "synthetic-test-only";

export function parseSyntheticInput(value: unknown): readonly unknown[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError("fixture input must be an object");
  const object = value as Record<string, unknown>;
  if (Object.keys(object).length !== 2 || object.purpose !== SYNTHETIC_PURPOSE || !Array.isArray(object.allocations)) {
    throw new TypeError("fixture input requires only synthetic-test-only purpose and allocations");
  }
  return object.allocations;
}

export async function generateFixture(value: unknown, selectedIndex: number) {
  const tree = await buildAllocationTree(parseSyntheticInput(value));
  const allocation = tree.allocations[selectedIndex];
  if (!allocation) throw new RangeError("selected allocation index is out of range");
  const path = tree.pathFor(selectedIndex);
  const serialized: SerializedAllocation = {
    identitySecret: allocation.identitySecret.toString(),
    campaignId: allocation.campaignId.toString(),
    payoutAddress: allocation.payoutAddress,
    maxAmount: allocation.maxAmount.toString(),
    allocationId: allocation.allocationId.toString(),
    randomSalt: allocation.randomSalt.toString(),
  };
  return {
    publicOutput: {
      schema: "relief-phase4-synthetic-v1",
      campaignId: allocation.campaignId.toString(),
      merkleDepth: MERKLE_DEPTH,
      allocationCount: tree.allocations.length,
      root: tree.root.toString(),
    },
    privateOutput: {
      schema: "relief-phase4-synthetic-v1",
      allocation: serialized,
      leaf: tree.leaves[selectedIndex].toString(),
      nullifier: (await allocationNullifier(allocation)).toString(),
      pathElements: path.pathElements.map(String),
      pathIndices: path.pathIndices.map(String),
      root: tree.root.toString(),
    },
  };
}
