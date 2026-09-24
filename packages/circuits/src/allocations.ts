import { buildPoseidon, type Poseidon } from "circomlibjs";
import { addressToField, MERKLE_CAPACITY, MERKLE_DEPTH, parseAllocation, parseField,
  type PrivateAllocation } from "@relief/shared";

let poseidonPromise: Promise<Poseidon> | undefined;
async function poseidon(): Promise<Poseidon> {
  poseidonPromise ??= buildPoseidon();
  return poseidonPromise;
}

export async function poseidonHash(inputs: readonly bigint[]): Promise<bigint> {
  if (inputs.length < 2 || inputs.length > 6) throw new RangeError("Poseidon arity must be 2 through 6");
  const safeInputs = inputs.map((value, index) => parseField(value, `poseidon input ${index}`));
  const hash = await poseidon();
  return parseField(hash.F.toObject(hash([...safeInputs])) as bigint, "poseidon output");
}

export function allocationPreimage(allocation: PrivateAllocation): readonly [bigint, bigint, bigint, bigint, bigint, bigint] {
  return [allocation.identitySecret, allocation.campaignId, addressToField(allocation.payoutAddress),
    allocation.maxAmount, allocation.allocationId, allocation.randomSalt];
}

export async function allocationLeaf(allocation: PrivateAllocation): Promise<bigint> {
  return poseidonHash(allocationPreimage(allocation));
}

export async function allocationNullifier(allocation: PrivateAllocation): Promise<bigint> {
  return poseidonHash([allocation.identitySecret, allocation.campaignId, allocation.allocationId]);
}

export type MerklePath = { pathElements: bigint[]; pathIndices: bigint[] };
export type AllocationTree = { root: bigint; leaves: bigint[]; allocations: PrivateAllocation[]; pathFor: (index: number) => MerklePath };

/** Fixed depth 8; unused leaves are literal field zero, parents use Poseidon(left, right). */
export async function buildAllocationTree(rawAllocations: readonly unknown[]): Promise<AllocationTree> {
  if (rawAllocations.length === 0 || rawAllocations.length > MERKLE_CAPACITY) {
    throw new RangeError(`tree requires 1 to ${MERKLE_CAPACITY} allocations`);
  }
  const allocations = rawAllocations.map(parseAllocation);
  const campaignId = allocations[0].campaignId;
  const allocationIds = new Set<string>();
  for (const allocation of allocations) {
    if (allocation.campaignId !== campaignId) throw new Error("all allocations in one tree must share campaignId");
    const id = allocation.allocationId.toString();
    if (allocationIds.has(id)) throw new Error("allocationId must be unique within a campaign tree");
    allocationIds.add(id);
  }
  const leaves = await Promise.all(allocations.map(allocationLeaf));
  const levels: bigint[][] = [[...leaves, ...Array<bigint>(MERKLE_CAPACITY - leaves.length).fill(0n)]];
  for (let depth = 0; depth < MERKLE_DEPTH; depth++) {
    const previous = levels[depth];
    const parents = await Promise.all(Array.from({ length: previous.length / 2 }, (_, index) =>
      poseidonHash([previous[index * 2], previous[index * 2 + 1]])));
    levels.push(parents);
  }
  if (levels[MERKLE_DEPTH][0] === 0n) throw new Error("zero Merkle root cannot be used by privacy-required treasury");
  return {
    root: levels[MERKLE_DEPTH][0], leaves, allocations,
    pathFor(index: number): MerklePath {
      if (!Number.isSafeInteger(index) || index < 0 || index >= allocations.length) throw new RangeError("allocation index is out of range");
      const pathElements: bigint[] = []; const pathIndices: bigint[] = [];
      let position = index;
      for (let depth = 0; depth < MERKLE_DEPTH; depth++) {
        pathElements.push(levels[depth][position ^ 1]);
        pathIndices.push(BigInt(position & 1));
        position >>= 1;
      }
      return { pathElements, pathIndices };
    },
  };
}

export async function rootFromPath(leaf: bigint, path: MerklePath): Promise<bigint> {
  if (path.pathElements.length !== MERKLE_DEPTH || path.pathIndices.length !== MERKLE_DEPTH) {
    throw new RangeError("Merkle path must have exactly eight levels");
  }
  let current = parseField(leaf, "leaf");
  for (let depth = 0; depth < MERKLE_DEPTH; depth++) {
    const sibling = parseField(path.pathElements[depth], `path element ${depth}`);
    const bit = path.pathIndices[depth];
    if (bit !== 0n && bit !== 1n) throw new RangeError("Merkle path index must be 0 or 1");
    current = bit === 0n ? await poseidonHash([current, sibling]) : await poseidonHash([sibling, current]);
  }
  return current;
}
