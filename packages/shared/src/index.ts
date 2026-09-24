/** Shared protocol constants. Expand public-signal semantics in a later phase. */
export const APPROVER_COUNT = 5;
export const APPROVAL_THRESHOLD = 3;

export const PUBLIC_SIGNAL_ORDER = [
  "beneficiaryRoot",
  "campaignId",
  "proposalId",
  "payoutAddressAsField",
  "amount",
  "allocationId",
  "nullifier",
] as const;

export type PublicSignalName = (typeof PUBLIC_SIGNAL_ORDER)[number];
