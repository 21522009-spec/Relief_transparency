import { ethers } from "hardhat";

async function main() {
  const chainId = (await ethers.provider.getNetwork()).chainId;
  if (chainId !== 31337n) {
    throw new Error("This Phase 2 deployment script is restricted to local Hardhat chain 31337.");
  }

  const [admin, proposer, guardian, approverA, approverB, approverC, approverD, approverE] =
    await ethers.getSigners();
  const token = await ethers.deployContract("MockVND", [admin.address]);
  await token.waitForDeployment();
  const treasury = await ethers.deployContract("ReliefTreasury", [
    admin.address,
    proposer.address,
    guardian.address,
    [approverA.address, approverB.address, approverC.address, approverD.address, approverE.address],
    3,
    await token.getAddress(),
    ethers.ZeroAddress,
    false,
  ]);
  await treasury.waitForDeployment();

  // No production verifier exists yet. Privacy-disabled mode is explicit and immutable.
  console.log(JSON.stringify({
    chainId: chainId.toString(),
    tokenAddress: await token.getAddress(),
    treasuryAddress: await treasury.getAddress(),
    verifierAddress: ethers.ZeroAddress,
    privacyRequired: false,
    approvers: [approverA.address, approverB.address, approverC.address, approverD.address, approverE.address],
    threshold: 3,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
