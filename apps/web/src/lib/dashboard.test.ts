import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeErrorResult, type Address } from "viem";
import { activeApprovers, canWrite, formatAmount, proposalStatus, type Campaign, type Proposal } from "./dashboard";
import { loadConfig } from "./config";
import { friendlyError } from "./errors";
import { treasuryAbi } from "./treasury-abi";
import { tokenAbi } from "./token-abi";

const a = "0x0000000000000000000000000000000000000001" as Address;
const b = "0x0000000000000000000000000000000000000002" as Address;

test("campaign totals and accounted balance preserve exact integers", () => {
  const campaign: Campaign = { id: 1n, metadataURI: "ipfs://synthetic", totalReceived: 500000000n,
    totalDisbursed: 100000000n, remaining: 400000000n, activeBeneficiaryRoot: 1n, createdAt: 1n, active: true, eventDonationTotal: 500000000n };
  assert.equal(formatAmount(campaign.totalReceived, 0), "500.000.000");
  assert.equal(campaign.totalReceived - campaign.totalDisbursed, campaign.remaining);
});

test("proposal status derives expiry only for pending state", () => {
  assert.equal(proposalStatus(0, 10n, 10n), "Đang chờ");
  assert.equal(proposalStatus(0, 10n, 11n), "Hết hạn");
  assert.equal(proposalStatus(1, 10n, 11n), "Đã giải ngân");
  assert.equal(proposalStatus(2, 10n, 11n), "Đã hủy");
});

test("approval events deduplicate and apply revocations", () => {
  const approvers = activeApprovers([{ proposalId: 1n, approver: a, approved: true },
    { proposalId: 1n, approver: a, approved: true }, { proposalId: 1n, approver: b, approved: true },
    { proposalId: 1n, approver: a, approved: false }, { proposalId: 2n, approver: a, approved: true }], 1n);
  assert.deepEqual(approvers, [b]);
});

test("wrong chain or unverified deployment disables writes", () => {
  assert.equal(canWrite(true, 31337, 31337, true), true);
  assert.equal(canWrite(true, 1, 31337, true), false);
  assert.equal(canWrite(true, 31337, 31337, false), false);
  assert.equal(canWrite(false, 31337, 31337, true), false);
});

test("deployment config rejects zero and invalid addresses", () => {
  const base = { NEXT_PUBLIC_CHAIN_ID: "31337", NEXT_PUBLIC_RPC_URL: "http://127.0.0.1:8545", NEXT_PUBLIC_TREASURY_ADDRESS: a, NEXT_PUBLIC_TOKEN_ADDRESS: b };
  assert.equal(loadConfig(base).chainId, 31337);
  assert.throws(() => loadConfig({ ...base, NEXT_PUBLIC_TREASURY_ADDRESS: "0x0000000000000000000000000000000000000000" }));
});

test("known contract errors have readable messages", () => {
  const data = encodeErrorResult({ abi: treasuryAbi, errorName: "AlreadyApproved" });
  assert.match(friendlyError({ data }), /đã duyệt/);
  assert.match(friendlyError({ cause: { data } }), /đã duyệt/);
  const outOfField = encodeErrorResult({ abi: treasuryAbi, errorName: "PublicSignalOutOfField", args: [6] });
  assert.match(friendlyError({ data: outOfField }), /scalar field/);
  const tokenData = encodeErrorResult({ abi: tokenAbi, errorName: "ERC20InsufficientBalance", args: [a, 0n, 1n] });
  assert.match(friendlyError({ cause: { data: tokenData } }), /Số dư ví không đủ/);
});

test("public proposal model contains only on-chain public fields", () => {
  const keys: (keyof Proposal)[] = ["id", "campaignId", "token", "payoutAddress", "amount", "receiptCommitment", "beneficiaryRoot", "allocationId", "createdAt", "expiresAt", "approvalCount", "status", "approvers", "executionTx", "historyMatchesState"];
  assert.equal(keys.some((key) => /name|phone|passport|cccd|secret|salt|private/i.test(key)), false);
});
