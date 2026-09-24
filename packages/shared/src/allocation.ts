/** BN254 scalar field used by Circom, circomlib Poseidon and ReliefTreasury. */
export const BN254_SCALAR_FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const MERKLE_DEPTH = 8;
export const MERKLE_CAPACITY = 1 << MERKLE_DEPTH;
export const MAX_AMOUNT_BITS = 64n;

export type PrivateAllocation = {
  identitySecret: bigint;
  campaignId: bigint;
  payoutAddress: `0x${string}`;
  maxAmount: bigint;
  allocationId: bigint;
  randomSalt: bigint;
};

export type SerializedAllocation = {
  identitySecret: string;
  campaignId: string;
  payoutAddress: string;
  maxAmount: string;
  allocationId: string;
  randomSalt: string;
};

/** Accept canonical unsigned decimal strings or bigint; never JS number. */
export function parseField(value: unknown, label: string, nonZero = false): bigint {
  if (typeof value !== "bigint" && (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value))) {
    throw new TypeError(`${label} must be a canonical decimal string or bigint`);
  }
  const field = typeof value === "bigint" ? value : BigInt(value);
  if (field < 0n || field >= BN254_SCALAR_FIELD || (nonZero && field === 0n)) {
    throw new RangeError(`${label} is outside the allowed BN254 field range`);
  }
  return field;
}

/** EVM hex address is an unsigned, big-endian 160-bit integer. */
export function addressToField(address: unknown): bigint {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new TypeError("payoutAddress must be a 20-byte EVM hex address");
  }
  return parseField(BigInt(address), "payoutAddress", true);
}

/** Reject extra keys so private identity/PII fields cannot slip into fixtures. */
export function parseAllocation(value: unknown): PrivateAllocation {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("allocation must be an object");
  }
  const record = value as Record<string, unknown>;
  const keys = ["identitySecret", "campaignId", "payoutAddress", "maxAmount", "allocationId", "randomSalt"];
  if (Object.keys(record).length !== keys.length || Object.keys(record).some((key) => !keys.includes(key))) {
    throw new TypeError("allocation must contain exactly the six approved fields");
  }
  addressToField(record.payoutAddress);
  const maxAmount = parseField(record.maxAmount, "maxAmount", true);
  if (maxAmount >= (1n << MAX_AMOUNT_BITS)) throw new RangeError("maxAmount exceeds the 64-bit demo bound");
  return {
    identitySecret: parseField(record.identitySecret, "identitySecret", true),
    campaignId: parseField(record.campaignId, "campaignId", true),
    payoutAddress: record.payoutAddress as `0x${string}`,
    maxAmount,
    allocationId: parseField(record.allocationId, "allocationId", true),
    randomSalt: parseField(record.randomSalt, "randomSalt", true),
  };
}
