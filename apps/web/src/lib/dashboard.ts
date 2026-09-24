import type { Address, Hex } from "viem";

export type Campaign = {
  id: bigint;
  metadataURI: string;
  totalReceived: bigint;
  totalDisbursed: bigint;
  remaining: bigint;
  activeBeneficiaryRoot: bigint;
  createdAt: bigint;
  active: boolean;
  eventDonationTotal: bigint;
};

export type Proposal = {
  id: bigint;
  campaignId: bigint;
  token: Address;
  payoutAddress: Address;
  amount: bigint;
  receiptCommitment: Hex;
  beneficiaryRoot: bigint;
  allocationId: bigint;
  createdAt: bigint;
  expiresAt: bigint;
  approvalCount: number;
  status: number;
  approvers: Address[];
  executionTx?: Hex;
  historyMatchesState: boolean;
};

export type Donation = { campaignId: bigint; donor: Address; amount: bigint; tx: Hex };

export function proposalStatus(status: number, expiresAt: bigint, now: bigint): string {
  if (status === 1) return "Đã giải ngân";
  if (status === 2) return "Đã hủy";
  if (status === 0 && now > expiresAt) return "Hết hạn";
  return "Đang chờ";
}

export function activeApprovers(
  events: { proposalId: bigint; approver: Address; approved: boolean }[],
  proposalId: bigint,
): Address[] {
  const active = new Map<string, Address>();
  for (const event of events) {
    if (event.proposalId !== proposalId) continue;
    const key = event.approver.toLowerCase();
    if (event.approved) active.set(key, event.approver);
    else active.delete(key);
  }
  return [...active.values()];
}

export function canWrite(configValid: boolean, walletChainId: number | null, expectedChainId: number, addressVerified: boolean): boolean {
  return configValid && walletChainId === expectedChainId && addressVerified;
}

export function formatAmount(amount: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = amount / base;
  const fraction = (amount % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("vi-VN")}${fraction ? `,${fraction}` : ""}`;
}
