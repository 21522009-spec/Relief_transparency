import { expect } from "chai";
import { ethers } from "hardhat";

describe("Phase 1 Hardhat scaffold", function () {
  it("deploys the compile-only placeholder", async function () {
    const phaseOne = await ethers.deployContract("PhaseOne");
    expect(await phaseOne.phase()).to.equal(1n);
  });
});
