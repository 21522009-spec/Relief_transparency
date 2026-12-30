import { addressToField, MAX_AMOUNT_BITS, parseField, PUBLIC_SIGNAL_ORDER } from "@relief/shared";
import { generateFixture } from "./fixture.js";

export const DEMO_PROPOSAL_ID = 1n;
export const DEMO_AMOUNT = 100_000_000n;

/** Validate all external field values before Circom can silently reduce them modulo r. */
export function validateProofInput(input: Record<string, unknown>): void {
  for (const name of PUBLIC_SIGNAL_ORDER) parseField(input[name], name, name === "allocationId" || name === "proposalId");
  for (const name of ["identitySecret", "randomSalt", "maxAmount"] as const) parseField(input[name], name, true);
  if (parseField(input.amount, "amount", true) >= 1n << MAX_AMOUNT_BITS ||
      parseField(input.maxAmount, "maxAmount", true) >= 1n << MAX_AMOUNT_BITS) {
    throw new RangeError("amount and maxAmount must be less than 2^64");
  }
  if (parseField(input.payoutAddressAsField, "payoutAddressAsField", true) >= 1n << 160n) {
    throw new RangeError("payout address must be unsigned 160-bit");
  }
  for (const name of ["pathElements", "pathIndices"] as const) {
    const values = input[name];
    if (!Array.isArray(values) || values.length !== 8) throw new TypeError(`${name} must have eight values`);
    values.forEach((value, index) => {
      const parsed = parseField(value, `${name}[${index}]`);
      if (name === "pathIndices" && parsed > 1n) throw new RangeError(`${name}[${index}] must be boolean`);
    });
  }
}

export async function syntheticProofInput(synthetic: unknown): Promise<Record<string, string | string[]>> {
  const { publicOutput, privateOutput } = await generateFixture(synthetic, 0);
  const allocation = privateOutput.allocation;
  const input = {
    beneficiaryRoot: publicOutput.root,
    campaignId: allocation.campaignId,
    proposalId: DEMO_PROPOSAL_ID.toString(),
    payoutAddressAsField: addressToField(allocation.payoutAddress).toString(),
    amount: DEMO_AMOUNT.toString(),
    allocationId: allocation.allocationId,
    nullifier: privateOutput.nullifier,
    identitySecret: allocation.identitySecret,
    randomSalt: allocation.randomSalt,
    maxAmount: allocation.maxAmount,
    pathElements: privateOutput.pathElements,
    pathIndices: privateOutput.pathIndices,
  };
  validateProofInput(input);
  return input;
}
