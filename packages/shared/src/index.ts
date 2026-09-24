/** Shared protocol constants and Phase 4 allocation encoding. */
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

export * from "./allocation.js";
