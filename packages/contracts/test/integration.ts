import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { MockVND, MockVerifier, ReliefTreasury } from "../typechain-types";

// This integration uses a configurable test verifier. It does not prove Merkle membership.
describe("Phase 2 local treasury integration", function () {
  it("records 500m donated, rejects 2 approvals, pays 100m at 3 approvals and blocks nullifier reuse", async function () {
    const [admin, proposer, guardian, a, b, c, d, e, donor, payout, executor] = await ethers.getSigners();
    const approvers = [a.address, b.address, c.address, d.address, e.address];
    const token = await ethers.deployContract("MockVND", [admin.address]) as unknown as MockVND;
    const verifier = await ethers.deployContract("MockVerifier") as unknown as MockVerifier;
    const treasury = await ethers.deployContract("ReliefTreasury", [
      admin.address, proposer.address, guardian.address, approvers, 3,
      await token.getAddress(), await verifier.getAddress(), true,
    ]) as unknown as ReliefTreasury;

    const campaignRoot = 123456789n;
    const allocationId = 42n;
    const nullifier = 555n;
    const receiptBytes = ethers.toUtf8Bytes("synthetic redacted receipt bytes");
    const receiptCommitment = ethers.sha256(receiptBytes);
    const proof: { a: [bigint, bigint]; b: [[bigint, bigint], [bigint, bigint]]; c: [bigint, bigint] } = {
      a: [0n, 0n], b: [[0n, 0n], [0n, 0n]], c: [0n, 0n],
    };

    await treasury.connect(proposer).createCampaign("ipfs://synthetic-redacted-metadata", campaignRoot);
    await token.connect(admin).mint(donor.address, 500_000_000n);
    await token.connect(donor).approve(await treasury.getAddress(), 500_000_000n);
    await treasury.connect(donor).donate(1, await token.getAddress(), 500_000_000n);

    const expiry = BigInt((await time.latest()) + 3600);
    await treasury.connect(proposer).createProposal(
      1, await token.getAddress(), payout.address, 100_000_000n,
      receiptCommitment, allocationId, expiry,
    );
    const signals = [campaignRoot, 1n, 1n, BigInt(payout.address), 100_000_000n, allocationId, nullifier];
    await treasury.connect(a).approveProposal(1);
    await treasury.connect(b).approveProposal(1);
    await expect(treasury.connect(executor).executeProposal(1, proof, signals))
      .to.be.revertedWithCustomError(treasury, "QuorumNotReached");
    await treasury.connect(c).approveProposal(1);
    const execution = await treasury.connect(executor).executeProposal(1, proof, signals);
    const executionReceipt = await execution.wait();

    const campaign = await treasury.campaigns(1);
    const firstProposal = await treasury.proposals(1);
    expect(campaign.totalReceived).to.equal(500_000_000n);
    expect(campaign.totalDisbursed).to.equal(100_000_000n);
    expect(await treasury.remainingCampaignBalance(1)).to.equal(400_000_000n);
    expect(await token.balanceOf(payout.address)).to.equal(100_000_000n);
    expect(firstProposal.status).to.equal(1n);
    expect(firstProposal.approvalCount).to.equal(3n);
    expect(firstProposal.receiptCommitment).to.equal(receiptCommitment);
    expect(await treasury.usedNullifiers(nullifier)).to.equal(true);
    expect(executionReceipt?.hash).to.match(/^0x[0-9a-fA-F]{64}$/);

    const campaignEvents = await treasury.queryFilter(treasury.filters.CampaignCreated());
    const donationEvents = await treasury.queryFilter(treasury.filters.DonationReceived());
    const proposalEvents = await treasury.queryFilter(treasury.filters.ProposalCreated());
    const approvalEvents = await treasury.queryFilter(treasury.filters.ProposalApproved());
    const executionEvents = await treasury.queryFilter(treasury.filters.ProposalExecuted());
    expect(campaignEvents).to.have.length(1);
    expect(donationEvents).to.have.length(1);
    expect(proposalEvents).to.have.length(1);
    expect(approvalEvents.map((event) => event.args.approver)).to.deep.equal([a.address, b.address, c.address]);
    expect(proposalEvents[0].args.receiptCommitment).to.equal(receiptCommitment);
    expect(executionEvents[0].transactionHash).to.equal(executionReceipt?.hash);
    expect(executionEvents[0].args.nullifier).to.equal(ethers.zeroPadValue(ethers.toBeHex(nullifier), 32));

    await treasury.connect(proposer).createProposal(
      1, await token.getAddress(), payout.address, 1n,
      receiptCommitment, allocationId + 1n, BigInt((await time.latest()) + 3600),
    );
    await treasury.connect(a).approveProposal(2);
    await treasury.connect(b).approveProposal(2);
    await treasury.connect(c).approveProposal(2);
    const reusedSignals = [campaignRoot, 1n, 2n, BigInt(payout.address), 1n, allocationId + 1n, nullifier];
    await expect(treasury.connect(executor).executeProposal(2, proof, reusedSignals))
      .to.be.revertedWithCustomError(treasury, "NullifierAlreadyUsed");
    expect((await treasury.proposals(2)).status).to.equal(0n);
    expect((await treasury.campaigns(1)).totalDisbursed).to.equal(100_000_000n);
  });
});
