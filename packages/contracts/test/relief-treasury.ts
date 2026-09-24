import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { AdversarialTestToken, MockVerifier, MockVND, ReliefTreasury } from "../typechain-types";

const ROOT = 123456789n;
const SECOND_ROOT = 987654321n;
const DONATION = 500_000_000n;
const PAYOUT = 100_000_000n;
const RECEIPT = ethers.sha256(ethers.toUtf8Bytes("synthetic redacted receipt bytes"));
const ALLOCATION = 42n;
const NULLIFIER = 555n;
const SCALAR_R = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const BASE_Q = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
const MAX_PROPOSAL_AMOUNT = (1n << 64n) - 1n;
const PROOF: { a: [bigint, bigint]; b: [[bigint, bigint], [bigint, bigint]]; c: [bigint, bigint] } = {
  a: [0n, 0n],
  b: [[0n, 0n], [0n, 0n]],
  c: [0n, 0n],
};

async function setup(tokenName: "MockVND" | "AdversarialTestToken" = "MockVND", privacyRequired = true) {
  const signers = await ethers.getSigners();
  const [admin, proposer, guardian, approverA, approverB, approverC, approverD, approverE, donor, payout, outsider] = signers;
  const approvers = [approverA, approverB, approverC, approverD, approverE];
  const token = tokenName === "MockVND"
    ? await ethers.deployContract("MockVND", [admin.address]) as unknown as MockVND
    : await ethers.deployContract("AdversarialTestToken") as unknown as AdversarialTestToken;
  const verifier = await ethers.deployContract("MockVerifier") as unknown as MockVerifier;
  const treasury = await ethers.deployContract("ReliefTreasury", [
    admin.address,
    proposer.address,
    guardian.address,
    approvers.map((signer) => signer.address),
    3,
    await token.getAddress(),
    privacyRequired ? await verifier.getAddress() : ethers.ZeroAddress,
    privacyRequired,
  ]) as unknown as ReliefTreasury;
  await token.mint(donor.address, DONATION);
  await token.connect(donor).approve(await treasury.getAddress(), DONATION);
  return { admin, proposer, guardian, approvers, donor, payout, outsider, token, verifier, treasury };
}

async function adversarialFixture() {
  return setup("AdversarialTestToken");
}

async function noProofFixture() {
  return setup("MockVND", false);
}

async function campaign(fixture: Awaited<ReturnType<typeof setup>>, root = ROOT) {
  await fixture.treasury.connect(fixture.proposer).createCampaign("ipfs://synthetic-redacted-metadata", root);
  return 1n;
}

async function proposal(
  fixture: Awaited<ReturnType<typeof setup>>,
  options: { campaignId?: bigint; amount?: bigint; allocationId?: bigint; expiry?: bigint } = {},
) {
  const campaignId = options.campaignId ?? 1n;
  const amount = options.amount ?? PAYOUT;
  const allocationId = options.allocationId ?? ALLOCATION;
  const expiry = options.expiry ?? BigInt((await time.latest()) + 3600);
  await fixture.treasury.connect(fixture.proposer).createProposal(
    campaignId, await fixture.token.getAddress(), fixture.payout.address,
    amount, RECEIPT, allocationId, expiry,
  );
  return (await fixture.treasury.nextProposalId()) - 1n;
}

async function signals(fixture: Awaited<ReturnType<typeof setup>>, proposalId: bigint, nullifier = NULLIFIER) {
  const item = await fixture.treasury.proposals(proposalId);
  return [
    item.beneficiaryRoot,
    item.campaignId,
    proposalId,
    BigInt(item.payoutAddress),
    item.amount,
    item.allocationId,
    nullifier,
  ];
}

async function approve(fixture: Awaited<ReturnType<typeof setup>>, proposalId: bigint, count = 3) {
  for (const signer of fixture.approvers.slice(0, count)) {
    await fixture.treasury.connect(signer).approveProposal(proposalId);
  }
}

describe("ReliefTreasury — Phase 2", function () {
  it("deploys five fixed approvers, threshold three, explicit roles and a test token", async function () {
    const f = await loadFixture(setup);
    expect(await f.treasury.getApprovers()).to.deep.equal(f.approvers.map((signer) => signer.address));
    expect(await f.treasury.APPROVER_COUNT()).to.equal(5n);
    expect(await f.treasury.APPROVAL_THRESHOLD()).to.equal(3n);
    expect(await f.treasury.SNARK_SCALAR_FIELD()).to.equal(SCALAR_R);
    expect(await f.treasury.MAX_PROPOSAL_AMOUNT()).to.equal(MAX_PROPOSAL_AMOUNT);
    expect(await f.treasury.isApprover(f.outsider.address)).to.equal(false);
    expect(await f.treasury.privacyRequired()).to.equal(true);
    expect(await f.token.name()).to.equal("Relief Mock VND");
    expect(await f.token.symbol()).to.equal("rVND");
    expect(await f.token.decimals()).to.equal(0n);
    expect(await f.treasury.hasRole(await f.treasury.PROPOSER_ROLE(), f.proposer.address)).to.equal(true);
    expect(await f.treasury.hasRole(await f.treasury.GUARDIAN_ROLE(), f.guardian.address)).to.equal(true);
  });

  it("rejects duplicate or zero approvers, invalid roles, tokens and required verifier", async function () {
    const f = await loadFixture(setup);
    const addresses = f.approvers.map((signer) => signer.address);
    const args = [f.admin.address, f.proposer.address, f.guardian.address, addresses,
      3, await f.token.getAddress(), await f.verifier.getAddress(), true] as const;
    const duplicate = [...addresses];
    duplicate[4] = duplicate[0];
    await expect(ethers.deployContract("ReliefTreasury", [args[0], args[1], args[2], duplicate, args[4], args[5], args[6], true]))
      .to.be.revertedWithCustomError(f.treasury, "DuplicateApprover");
    const zeroApprover = [...addresses];
    zeroApprover[2] = ethers.ZeroAddress;
    await expect(ethers.deployContract("ReliefTreasury", [args[0], args[1], args[2], zeroApprover, args[4], args[5], args[6], true]))
      .to.be.revertedWithCustomError(f.treasury, "InvalidApprover");
    await expect(ethers.deployContract("ReliefTreasury", [ethers.ZeroAddress, args[1], args[2], addresses, args[4], args[5], args[6], true]))
      .to.be.revertedWithCustomError(f.treasury, "ZeroAddress");
    await expect(ethers.deployContract("ReliefTreasury", [args[0], args[1], args[2], addresses, 2, args[5], args[6], true]))
      .to.be.revertedWithCustomError(f.treasury, "InvalidThreshold");
    await expect(ethers.deployContract("ReliefTreasury", [args[0], args[1], args[2], addresses, args[4], f.outsider.address, args[6], true]))
      .to.be.revertedWithCustomError(f.treasury, "UnsupportedToken");
    await expect(ethers.deployContract("ReliefTreasury", [args[0], args[1], args[2], addresses, args[4], args[5], ethers.ZeroAddress, true]))
      .to.be.revertedWithCustomError(f.treasury, "InvalidVerifier");
  });

  it("enforces proposer authorization, valid root and campaign state", async function () {
    const f = await loadFixture(setup);
    await expect(f.treasury.connect(f.outsider).createCampaign("ipfs://synthetic", ROOT)).to.be.reverted;
    await expect(f.treasury.connect(f.proposer).createCampaign("", ROOT))
      .to.be.revertedWithCustomError(f.treasury, "InvalidMetadataURI");
    await expect(f.treasury.connect(f.proposer).createCampaign("ipfs://synthetic", 0))
      .to.be.revertedWithCustomError(f.treasury, "InvalidRoot");
    await expect(f.treasury.connect(f.proposer).createCampaign("ipfs://synthetic", await f.treasury.SNARK_SCALAR_FIELD()))
      .to.be.revertedWithCustomError(f.treasury, "InvalidRoot");
    await campaign(f);
    await expect(f.treasury.connect(f.proposer).createCampaign("ipfs://synthetic-second-campaign", ROOT))
      .to.emit(f.treasury, "CampaignCreated");
    expect(await f.treasury.nextCampaignId()).to.equal(3n);
    expect((await f.treasury.campaigns(2)).metadataURI).to.equal("ipfs://synthetic-second-campaign");
    await expect(f.treasury.connect(f.proposer).updateBeneficiaryRoot(1, SECOND_ROOT))
      .to.emit(f.treasury, "BeneficiaryRootUpdated").withArgs(1, ROOT, SECOND_ROOT);
    await expect(f.treasury.connect(f.proposer).setCampaignStatus(1, false))
      .to.emit(f.treasury, "CampaignStatusChanged").withArgs(1, false);
    expect((await f.treasury.campaigns(1)).active).to.equal(false);
    await expect(f.treasury.connect(f.outsider).setCampaignStatus(1, true)).to.be.reverted;
    await expect(f.treasury.connect(f.outsider).updateBeneficiaryRoot(1, ROOT)).to.be.reverted;
    await expect(f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), 1))
      .to.be.revertedWithCustomError(f.treasury, "InactiveCampaign");
    await expect(f.treasury.connect(f.proposer).updateBeneficiaryRoot(3, SECOND_ROOT))
      .to.be.revertedWithCustomError(f.treasury, "UnknownCampaign");
  });

  it("uses scalar r for campaign roots and allocation IDs, rejecting the interval [r, q)", async function () {
    const f = await loadFixture(setup);
    await expect(f.treasury.connect(f.proposer).createCampaign("ipfs://synthetic", SCALAR_R - 1n))
      .to.emit(f.treasury, "CampaignCreated");
    for (const invalid of [SCALAR_R, BASE_Q - 1n, BASE_Q]) {
      await expect(f.treasury.connect(f.proposer).createCampaign("ipfs://synthetic", invalid))
        .to.be.revertedWithCustomError(f.treasury, "InvalidRoot");
      await expect(f.treasury.connect(f.proposer).updateBeneficiaryRoot(1, invalid))
        .to.be.revertedWithCustomError(f.treasury, "InvalidRoot");
    }
    const expiry = BigInt((await time.latest()) + 3600);
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1n, RECEIPT, SCALAR_R - 1n, expiry))
      .to.emit(f.treasury, "ProposalCreated");
    for (const invalid of [SCALAR_R, BASE_Q - 1n, BASE_Q]) {
      await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1n, RECEIPT, invalid, expiry))
        .to.be.revertedWithCustomError(f.treasury, "InvalidAllocationId");
    }
  });

  it("attributes only atomic supported-token donations and rejects zero, unknown and inactive campaigns", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await expect(f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION))
      .to.emit(f.treasury, "DonationReceived").withArgs(1, f.donor.address, await f.token.getAddress(), DONATION);
    expect((await f.treasury.campaigns(1)).totalReceived).to.equal(DONATION);
    expect(await f.treasury.remainingCampaignBalance(1)).to.equal(DONATION);
    expect(await f.token.balanceOf(await f.treasury.getAddress())).to.equal(DONATION);
    await expect(f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), 0))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAmount");
    await expect(f.treasury.connect(f.donor).donate(1, ethers.ZeroAddress, 1))
      .to.be.revertedWithCustomError(f.treasury, "UnsupportedToken");
    await expect(f.treasury.connect(f.donor).donate(2, await f.token.getAddress(), 1))
      .to.be.revertedWithCustomError(f.treasury, "UnknownCampaign");
  });

  it("does not count direct token transfers as campaign donations", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.token.connect(f.donor).transfer(await f.treasury.getAddress(), 1n);
    expect((await f.treasury.campaigns(1)).totalReceived).to.equal(0n);
    expect(await f.treasury.remainingCampaignBalance(1)).to.equal(0n);
  });

  it("reverts the token transfer and accounting when a supported token credits less than requested", async function () {
    const f = await loadFixture(adversarialFixture);
    await campaign(f);
    const adversarial = await ethers.getContractAt("AdversarialTestToken", await f.token.getAddress());
    await adversarial.setShortCredit(true);
    const donorBefore = await f.token.balanceOf(f.donor.address);
    const allowanceBefore = await f.token.allowance(f.donor.address, await f.treasury.getAddress());
    await expect(f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION))
      .to.be.revertedWithCustomError(f.treasury, "UnsupportedTransferAmount");
    expect(await f.token.balanceOf(f.donor.address)).to.equal(donorBefore);
    expect(await f.token.balanceOf(await f.treasury.getAddress())).to.equal(0n);
    expect(await f.token.allowance(f.donor.address, await f.treasury.getAddress())).to.equal(allowanceBefore);
    expect((await f.treasury.campaigns(1)).totalReceived).to.equal(0n);
  });

  it("validates proposals and snapshots the root with immutable business fields", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    const first = await proposal(f);
    const before = await f.treasury.proposals(first);
    await f.treasury.connect(f.proposer).updateBeneficiaryRoot(1, SECOND_ROOT);
    const second = await proposal(f, { allocationId: 43n });
    expect((await f.treasury.proposals(first)).beneficiaryRoot).to.equal(ROOT);
    expect((await f.treasury.proposals(second)).beneficiaryRoot).to.equal(SECOND_ROOT);
    await f.treasury.connect(f.approvers[0]).approveProposal(first);
    const after = await f.treasury.proposals(first);
    for (const key of ["campaignId", "token", "payoutAddress", "amount", "receiptCommitment", "beneficiaryRoot", "allocationId", "createdAt", "expiresAt"] as const) {
      expect(after[key]).to.equal(before[key]);
    }
    const expiry = BigInt((await time.latest()) + 3600);
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), ethers.ZeroAddress, 1, RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "ZeroAddress");
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 0, RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAmount");
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, await f.treasury.SNARK_SCALAR_FIELD(), RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAmount");
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1, ethers.ZeroHash, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidReceiptCommitment");
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1, RECEIPT, 0, expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAllocationId");
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1, RECEIPT, await f.treasury.SNARK_SCALAR_FIELD(), expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAllocationId");
    await expect(f.treasury.connect(f.proposer).createProposal(1, f.outsider.address, f.payout.address, 1, RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "UnsupportedToken");
    await expect(f.treasury.connect(f.proposer).createProposal(1, ethers.ZeroAddress, f.payout.address, 1, RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "UnsupportedToken");
    await expect(f.treasury.connect(f.proposer).createProposal(2, await f.token.getAddress(), f.payout.address, 1, RECEIPT, 1, expiry))
      .to.be.revertedWithCustomError(f.treasury, "UnknownCampaign");
    await expect(f.treasury.connect(f.outsider).createProposal(1, await f.token.getAddress(), f.payout.address, 1, RECEIPT, 1, expiry))
      .to.be.reverted;
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1, RECEIPT, 1, 1))
      .to.be.revertedWithCustomError(f.treasury, "InvalidExpiry");
    const tooLate = BigInt((await time.latest()) + 31 * 24 * 60 * 60);
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, 1, RECEIPT, 1, tooLate))
      .to.be.revertedWithCustomError(f.treasury, "InvalidExpiry");
  });

  it("accepts the 64-bit proposal maximum with sufficient accounting, rejects 2^64, and does not cap donations", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    const donation = 1n << 64n;
    await f.token.mint(f.donor.address, donation);
    await f.token.connect(f.donor).approve(await f.treasury.getAddress(), donation);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), donation);
    expect((await f.treasury.campaigns(1)).totalReceived).to.equal(donation);
    const expiry = BigInt((await time.latest()) + 3600);
    await expect(f.treasury.connect(f.proposer).createProposal(1, await f.token.getAddress(), f.payout.address, donation, RECEIPT, 1n, expiry))
      .to.be.revertedWithCustomError(f.treasury, "InvalidAmount");
    const id = await proposal(f, { amount: MAX_PROPOSAL_AMOUNT });
    expect((await f.treasury.proposals(id)).amount).to.equal(MAX_PROPOSAL_AMOUNT);
    await approve(f, id);
    await f.treasury.executeProposal(id, PROOF, await signals(f, id));
    expect(await f.token.balanceOf(f.payout.address)).to.equal(MAX_PROPOSAL_AMOUNT);
    expect(await f.treasury.remainingCampaignBalance(1)).to.equal(1n);
  });

  it("counts unique approvals, permits revocation and rejects non-approvers or duplicate actions", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    const id = await proposal(f);
    await expect(f.treasury.connect(f.outsider).approveProposal(id))
      .to.be.revertedWithCustomError(f.treasury, "NotApprover");
    await expect(f.treasury.connect(f.approvers[0]).revokeApproval(id))
      .to.be.revertedWithCustomError(f.treasury, "ApprovalNotFound");
    await expect(f.treasury.connect(f.approvers[0]).approveProposal(id))
      .to.emit(f.treasury, "ProposalApproved").withArgs(id, f.approvers[0].address, 1);
    await expect(f.treasury.connect(f.approvers[0]).approveProposal(id))
      .to.be.revertedWithCustomError(f.treasury, "AlreadyApproved");
    await f.treasury.connect(f.approvers[1]).approveProposal(id);
    await expect(f.treasury.connect(f.approvers[0]).revokeApproval(id))
      .to.emit(f.treasury, "ProposalApprovalRevoked").withArgs(id, f.approvers[0].address, 1);
    expect(await f.treasury.hasApproved(id, f.approvers[0].address)).to.equal(false);
    expect((await f.treasury.proposals(id)).approvalCount).to.equal(1n);
    await expect(f.treasury.connect(f.approvers[0]).revokeApproval(id))
      .to.be.revertedWithCustomError(f.treasury, "ApprovalNotFound");
    await expect(f.treasury.connect(f.outsider).revokeApproval(id))
      .to.be.revertedWithCustomError(f.treasury, "NotApprover");
  });

  it("keeps approvalCount equal to active unique approvals through five votes and revocations", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    const id = await proposal(f);
    for (const signer of f.approvers) {
      await f.treasury.connect(signer).approveProposal(id);
      const active = await Promise.all(f.approvers.map((member) => f.treasury.hasApproved(id, member.address)));
      expect((await f.treasury.proposals(id)).approvalCount).to.equal(BigInt(active.filter(Boolean).length));
    }
    for (const signer of [f.approvers[1], f.approvers[3]]) {
      await f.treasury.connect(signer).revokeApproval(id);
      const active = await Promise.all(f.approvers.map((member) => f.treasury.hasApproved(id, member.address)));
      expect((await f.treasury.proposals(id)).approvalCount).to.equal(BigInt(active.filter(Boolean).length));
    }
    await f.treasury.connect(f.approvers[1]).approveProposal(id);
    expect((await f.treasury.proposals(id)).approvalCount).to.equal(4n);
  });

  it("requires three approvals and a valid verifier result, then executes exactly once", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    const publicSignals = await signals(f, id);
    for (let count = 0; count < 3; count++) {
      if (count > 0) await f.treasury.connect(f.approvers[count - 1]).approveProposal(id);
      await expect(f.treasury.connect(f.outsider).executeProposal(id, PROOF, publicSignals))
        .to.be.revertedWithCustomError(f.treasury, "QuorumNotReached");
    }
    await f.treasury.connect(f.approvers[2]).approveProposal(id);
    await f.verifier.setValid(false);
    await expect(f.treasury.connect(f.outsider).executeProposal(id, PROOF, publicSignals))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProof");
    expect((await f.treasury.proposals(id)).status).to.equal(0n);
    expect(await f.treasury.usedNullifiers(NULLIFIER)).to.equal(false);
    await f.verifier.setValid(true);
    await expect(f.treasury.connect(f.outsider).executeProposal(id, PROOF, publicSignals))
      .to.emit(f.treasury, "ProposalExecuted")
      .withArgs(id, ethers.zeroPadValue(ethers.toBeHex(NULLIFIER), 32), f.payout.address, await f.token.getAddress(), PAYOUT);
    expect((await f.treasury.proposals(id)).status).to.equal(1n);
    expect(await f.treasury.usedNullifiers(NULLIFIER)).to.equal(true);
    expect(await f.token.balanceOf(f.payout.address)).to.equal(PAYOUT);
    expect((await f.treasury.campaigns(1)).totalReceived).to.equal(DONATION);
    expect((await f.treasury.campaigns(1)).totalDisbursed).to.equal(PAYOUT);
    expect(await f.treasury.remainingCampaignBalance(1)).to.equal(DONATION - PAYOUT);
    await expect(f.treasury.executeProposal(id, PROOF, publicSignals))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    await expect(f.treasury.connect(f.proposer).cancelProposal(id))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    await expect(f.treasury.connect(f.approvers[0]).revokeApproval(id))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    await expect(f.treasury.connect(f.approvers[3]).approveProposal(id))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
  });

  it("rejects every mismatched proposal signal and a reused nullifier", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    const correct = await signals(f, id);
    for (let i = 0; i < 6; i++) {
      const wrong = [...correct];
      wrong[i] += 1n;
      await expect(f.treasury.executeProposal(id, PROOF, wrong))
        .to.be.revertedWithCustomError(f.treasury, "PublicSignalMismatch").withArgs(i);
    }
    const zeroNullifier = [...correct];
    zeroNullifier[6] = 0n;
    await expect(f.treasury.executeProposal(id, PROOF, zeroNullifier))
      .to.be.revertedWithCustomError(f.treasury, "InvalidNullifier");
    await f.treasury.executeProposal(id, PROOF, correct);
    const second = await proposal(f, { allocationId: 43n });
    await approve(f, second);
    await expect(f.treasury.executeProposal(second, PROOF, await signals(f, second, NULLIFIER)))
      .to.be.revertedWithCustomError(f.treasury, "NullifierAlreadyUsed");
    expect((await f.treasury.proposals(second)).status).to.equal(0n);
  });

  it("rejects every public signal in [r, q), including nullifier, before proof verification", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    const correct = await signals(f, id);
    for (let index = 0; index < 7; index++) {
      for (const invalid of [SCALAR_R, BASE_Q - 1n]) {
        const wrong = [...correct];
        wrong[index] = invalid;
        await expect(f.treasury.executeProposal(id, PROOF, wrong))
          .to.be.revertedWithCustomError(f.treasury, "PublicSignalOutOfField").withArgs(index);
      }
    }
    expect((await f.treasury.proposals(id)).status).to.equal(0n);
    const maxValidNullifier = [...correct];
    maxValidNullifier[6] = SCALAR_R - 1n;
    await f.treasury.executeProposal(id, PROOF, maxValidNullifier);
    expect(await f.treasury.usedNullifiers(SCALAR_R - 1n)).to.equal(true);
  });

  it("rejects cancellation and execution after expiry or cancellation", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    const cancelled = await proposal(f);
    await approve(f, cancelled);
    await expect(f.treasury.connect(f.proposer).cancelProposal(cancelled))
      .to.emit(f.treasury, "ProposalCancelled").withArgs(cancelled, f.proposer.address);
    await expect(f.treasury.connect(f.approvers[0]).approveProposal(cancelled))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    await expect(f.treasury.executeProposal(cancelled, PROOF, await signals(f, cancelled)))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    await expect(f.treasury.connect(f.proposer).cancelProposal(cancelled))
      .to.be.revertedWithCustomError(f.treasury, "InvalidProposalState");
    const expiring = await proposal(f, { allocationId: 43n, expiry: BigInt((await time.latest()) + 10) });
    await approve(f, expiring);
    await time.increase(11);
    await expect(f.treasury.executeProposal(expiring, PROOF, await signals(f, expiring)))
      .to.be.revertedWithCustomError(f.treasury, "ProposalExpired");
    await expect(f.treasury.connect(f.approvers[0]).revokeApproval(expiring))
      .to.be.revertedWithCustomError(f.treasury, "ProposalExpired");
    await expect(f.treasury.connect(f.approvers[3]).approveProposal(expiring))
      .to.be.revertedWithCustomError(f.treasury, "ProposalExpired");
  });

  it("allows execution at the exact expiry timestamp", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const expiry = BigInt((await time.latest()) + 20);
    const id = await proposal(f, { expiry });
    await approve(f, id);
    await time.setNextBlockTimestamp(Number(expiry));
    await f.treasury.executeProposal(id, PROOF, await signals(f, id));
    expect((await f.treasury.proposals(id)).status).to.equal(1n);
  });

  it("guardian pause blocks donations and execution; admin alone may unpause", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    await expect(f.treasury.connect(f.outsider).pause()).to.be.reverted;
    await expect(f.treasury.connect(f.guardian).pause()).to.emit(f.treasury, "Paused");
    const proposalBefore = await f.treasury.proposals(id);
    const campaignBefore = await f.treasury.campaigns(1);
    const treasuryBalanceBefore = await f.token.balanceOf(await f.treasury.getAddress());
    await expect(f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), 1)).to.be.reverted;
    await expect(f.treasury.executeProposal(id, PROOF, await signals(f, id))).to.be.reverted;
    expect(await f.treasury.proposals(id)).to.deep.equal(proposalBefore);
    expect(await f.treasury.campaigns(1)).to.deep.equal(campaignBefore);
    expect(await f.token.balanceOf(await f.treasury.getAddress())).to.equal(treasuryBalanceBefore);
    expect(await f.treasury.usedNullifiers(NULLIFIER)).to.equal(false);
    await expect(f.treasury.connect(f.guardian).unpause()).to.be.reverted;
    await expect(f.treasury.connect(f.admin).unpause()).to.emit(f.treasury, "Unpaused");
    await f.treasury.executeProposal(id, PROOF, await signals(f, id));
    expect(await f.token.balanceOf(f.payout.address)).to.equal(PAYOUT);
  });

  it("does not give the guardian a payout bypass", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await expect(f.treasury.connect(f.guardian).executeProposal(id, PROOF, await signals(f, id)))
      .to.be.revertedWithCustomError(f.treasury, "QuorumNotReached");
    expect(await f.token.balanceOf(f.payout.address)).to.equal(0n);
  });

  it("keeps totalDisbursed within attributed donations across multiple proposals", async function () {
    const f = await loadFixture(setup);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const first = await proposal(f, { amount: 400_000_000n });
    await approve(f, first);
    await f.treasury.executeProposal(first, PROOF, await signals(f, first));
    const second = await proposal(f, { amount: 200_000_000n, allocationId: 43n });
    await approve(f, second);
    await expect(f.treasury.executeProposal(second, PROOF, await signals(f, second, NULLIFIER + 1n)))
      .to.be.revertedWithCustomError(f.treasury, "InsufficientCampaignBalance");
    const state = await f.treasury.campaigns(1);
    expect(state.totalDisbursed).to.equal(400_000_000n);
    expect(state.totalDisbursed).to.be.lte(state.totalReceived);
    expect(await f.treasury.remainingCampaignBalance(1)).to.equal(100_000_000n);
  });

  it("rejects insufficient campaign accounting and actual token balance", async function () {
    const f = await loadFixture(adversarialFixture);
    await campaign(f);
    const id = await proposal(f);
    await approve(f, id);
    await expect(f.treasury.executeProposal(id, PROOF, await signals(f, id)))
      .to.be.revertedWithCustomError(f.treasury, "InsufficientCampaignBalance");
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const adversarial = await ethers.getContractAt("AdversarialTestToken", await f.token.getAddress());
    await adversarial.forceBurn(await f.treasury.getAddress(), DONATION - 1n);
    await expect(f.treasury.executeProposal(id, PROOF, await signals(f, id)))
      .to.be.revertedWithCustomError(f.treasury, "InsufficientTokenBalance");
    expect((await f.treasury.proposals(id)).status).to.equal(0n);
    expect(await f.treasury.usedNullifiers(NULLIFIER)).to.equal(false);
    expect((await f.treasury.campaigns(1)).totalDisbursed).to.equal(0n);
  });

  it("blocks a nested execution during the external token transfer", async function () {
    const f = await loadFixture(adversarialFixture);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    const publicSignals = await signals(f, id);
    const payload = f.treasury.interface.encodeFunctionData("executeProposal", [id, PROOF, publicSignals]);
    const adversarial = await ethers.getContractAt("AdversarialTestToken", await f.token.getAddress());
    await adversarial.configureReentry(await f.treasury.getAddress(), payload);
    await f.treasury.executeProposal(id, PROOF, publicSignals);
    expect(await adversarial.attempted()).to.equal(true);
    expect(await adversarial.reentrySucceeded()).to.equal(false);
    expect(await f.token.balanceOf(f.payout.address)).to.equal(PAYOUT);
    expect((await f.treasury.campaigns(1)).totalDisbursed).to.equal(PAYOUT);
  });

  it("rolls back status, accounting and nullifier if the outgoing token transfer fails", async function () {
    const f = await loadFixture(adversarialFixture);
    await campaign(f);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    const adversarial = await ethers.getContractAt("AdversarialTestToken", await f.token.getAddress());
    await adversarial.configureReentry(await f.treasury.getAddress(), "0x");
    await adversarial.setRejectOutgoing(true);
    await expect(f.treasury.executeProposal(id, PROOF, await signals(f, id)))
      .to.be.revertedWith("SyntheticTransferFailure");
    expect((await f.treasury.proposals(id)).status).to.equal(0n);
    expect((await f.treasury.campaigns(1)).totalDisbursed).to.equal(0n);
    expect(await f.treasury.usedNullifiers(NULLIFIER)).to.equal(false);
    expect(await f.token.balanceOf(f.payout.address)).to.equal(0n);
  });

  it("supports immutable no-proof mode only when selected at deployment", async function () {
    const f = await loadFixture(noProofFixture);
    await campaign(f, 0n);
    await f.treasury.connect(f.donor).donate(1, await f.token.getAddress(), DONATION);
    const id = await proposal(f);
    await approve(f, id);
    await f.verifier.setValid(false);
    await f.treasury.executeProposal(id, PROOF, await signals(f, id));
    expect(await f.token.balanceOf(f.payout.address)).to.equal(PAYOUT);
    expect(await f.treasury.privacyRequired()).to.equal(false);
  });
});
