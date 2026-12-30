import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { MockVND, ReliefTreasury } from "../typechain-types";

const circuitRoot = resolve(__dirname, "../../circuits");
const proofJson = JSON.parse(readFileSync(resolve(circuitRoot, "test-vectors/proof.synthetic.json"), "utf8"));
const signalsJson = JSON.parse(readFileSync(resolve(circuitRoot, "test-vectors/public.synthetic.json"), "utf8")) as string[];
const signals = signalsJson.map(BigInt) as [bigint, bigint, bigint, bigint, bigint, bigint, bigint];
const proof = {
  a: [BigInt(proofJson.pi_a[0]), BigInt(proofJson.pi_a[1])] as [bigint, bigint],
  // Native snarkjs Fq2 order. The adapter performs the EVM coefficient swap.
  b: [
    [BigInt(proofJson.pi_b[0][0]), BigInt(proofJson.pi_b[0][1])],
    [BigInt(proofJson.pi_b[1][0]), BigInt(proofJson.pi_b[1][1])],
  ] as [[bigint, bigint], [bigint, bigint]],
  c: [BigInt(proofJson.pi_c[0]), BigInt(proofJson.pi_c[1])] as [bigint, bigint],
};

describe("Phase 5 real Groth16 verifier integration", function () {
  it("verifies the synthetic proof and rejects every individually altered public signal", async function () {
    const generated = await ethers.deployContract("Groth16Verifier");
    const adapter = await ethers.deployContract("ReliefVerifierAdapter", [await generated.getAddress()]);
    expect(await adapter.verifyProof(proof, signals)).to.equal(true);
    const gas = await adapter.verifyProof.estimateGas(proof, signals);
    console.log(`REAL_VERIFIER_GAS=${gas}`);
    for (let i = 0; i < signals.length; i++) {
      const mutated = [...signals] as typeof signals;
      mutated[i] += 1n;
      expect(await adapter.verifyProof(proof, mutated), `signal ${i}`).to.equal(false);
    }
  });

  it("executes only with quorum and a real proof, retains root snapshot and blocks replay", async function () {
    const [admin, proposer, guardian, a, b, c, d, e, donor, executor] = await ethers.getSigners();
    const generated = await ethers.deployContract("Groth16Verifier");
    const adapter = await ethers.deployContract("ReliefVerifierAdapter", [await generated.getAddress()]);
    const token = await ethers.deployContract("MockVND", [admin.address]) as unknown as MockVND;
    const treasury = await ethers.deployContract("ReliefTreasury", [
      admin.address, proposer.address, guardian.address,
      [a.address, b.address, c.address, d.address, e.address], 3,
      await token.getAddress(), await adapter.getAddress(), true,
    ]) as unknown as ReliefTreasury;
    for (let i = 0; i < 7; i++) {
      await treasury.connect(proposer).createCampaign("ipfs://synthetic-redacted-metadata", signals[0]);
    }
    expect(await treasury.nextCampaignId()).to.equal(8n);
    await token.connect(admin).mint(donor.address, 500_000_000n);
    await token.connect(donor).approve(await treasury.getAddress(), 500_000_000n);
    await treasury.connect(donor).donate(7, await token.getAddress(), 500_000_000n);
    const payout = ethers.getAddress(ethers.toBeHex(signals[3], 20));
    const receipt = ethers.sha256(ethers.toUtf8Bytes("synthetic redacted receipt"));
    const expiry = BigInt((await time.latest()) + 3600);
    await treasury.connect(proposer).createProposal(7, await token.getAddress(), payout, signals[4], receipt, signals[5], expiry);
    await treasury.connect(proposer).updateBeneficiaryRoot(7, signals[0] + 1n);
    expect((await treasury.proposals(1)).beneficiaryRoot).to.equal(signals[0]);
    expect((await treasury.campaigns(7)).activeBeneficiaryRoot).to.equal(signals[0] + 1n);

    await treasury.connect(a).approveProposal(1);
    await treasury.connect(b).approveProposal(1);
    await expect(treasury.connect(executor).executeProposal(1, proof, signals))
      .to.be.revertedWithCustomError(treasury, "QuorumNotReached");
    await treasury.connect(c).approveProposal(1);
    const receiptTx = await (await treasury.connect(executor).executeProposal(1, proof, signals)).wait();
    console.log(`REAL_EXECUTE_GAS=${receiptTx?.gasUsed}`);
    expect(await token.balanceOf(payout)).to.equal(signals[4]);
    expect((await treasury.proposals(1)).status).to.equal(1n);
    expect(await treasury.usedNullifiers(signals[6])).to.equal(true);

    await treasury.connect(proposer).createProposal(7, await token.getAddress(), payout, signals[4], receipt, signals[5], BigInt((await time.latest()) + 3600));
    await treasury.connect(a).approveProposal(2);
    await treasury.connect(b).approveProposal(2);
    await treasury.connect(c).approveProposal(2);
    const otherProposalSignals = [...signals] as typeof signals;
    otherProposalSignals[0] += 1n;
    otherProposalSignals[2] = 2n;
    await expect(treasury.connect(executor).executeProposal(2, proof, otherProposalSignals))
      .to.be.revertedWithCustomError(treasury, "NullifierAlreadyUsed");
    await expect(treasury.connect(executor).executeProposal(2, proof, signals))
      .to.be.revertedWithCustomError(treasury, "PublicSignalMismatch").withArgs(0);
  });

  it("rejects a valid proof reused for another proposal before its nullifier is spent", async function () {
    const [admin, proposer, guardian, a, b, c, d, e, donor, executor] = await ethers.getSigners();
    const generated = await ethers.deployContract("Groth16Verifier");
    const adapter = await ethers.deployContract("ReliefVerifierAdapter", [await generated.getAddress()]);
    const token = await ethers.deployContract("MockVND", [admin.address]) as unknown as MockVND;
    const treasury = await ethers.deployContract("ReliefTreasury", [admin.address, proposer.address, guardian.address,
      [a.address, b.address, c.address, d.address, e.address], 3, await token.getAddress(), await adapter.getAddress(), true]) as unknown as ReliefTreasury;
    for (let i = 0; i < 7; i++) await treasury.connect(proposer).createCampaign("ipfs://synthetic", signals[0]);
    await token.connect(admin).mint(donor.address, 500_000_000n);
    await token.connect(donor).approve(await treasury.getAddress(), 500_000_000n);
    await treasury.connect(donor).donate(7, await token.getAddress(), 500_000_000n);
    const payout = ethers.getAddress(ethers.toBeHex(signals[3], 20));
    const receipt = ethers.sha256(ethers.toUtf8Bytes("synthetic receipt"));
    for (let i = 0; i < 2; i++) await treasury.connect(proposer).createProposal(7, await token.getAddress(), payout, signals[4], receipt, signals[5], BigInt((await time.latest()) + 3600));
    await treasury.connect(a).approveProposal(2);
    await treasury.connect(b).approveProposal(2);
    await treasury.connect(c).approveProposal(2);
    const otherProposalSignals = [...signals] as typeof signals;
    otherProposalSignals[2] = 2n;
    await expect(treasury.connect(executor).executeProposal(2, proof, otherProposalSignals))
      .to.be.revertedWithCustomError(treasury, "InvalidProof");
  });
});
