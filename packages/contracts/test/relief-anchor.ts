import { expect } from "chai";
import { ethers } from "hardhat";

const h = (text: string) => ethers.sha256(ethers.toUtf8Bytes(text));

describe("ReliefAnchor", function () {
  it("only the writer anchors, batches are contiguous and never overlap", async function () {
    const [deployer, server, stranger] = await ethers.getSigners();
    const anchor = await ethers.deployContract("ReliefAnchor", [server.address]);
    expect(await anchor.writer()).to.equal(server.address);
    expect(await anchor.lastSeq()).to.equal(0n);

    await expect(anchor.connect(stranger).anchor(1, 3, h("r1"), h("h1"))).to.be.revertedWithCustomError(anchor, "NotWriter");
    await expect(anchor.connect(deployer).anchor(1, 3, h("r1"), h("h1"))).to.be.revertedWithCustomError(anchor, "NotWriter");
    await expect(anchor.connect(server).anchor(2, 3, h("r1"), h("h1"))).to.be.revertedWithCustomError(anchor, "NotContiguous").withArgs(1);
    await expect(anchor.connect(server).anchor(1, 0, h("r1"), h("h1"))).to.be.revertedWithCustomError(anchor, "EmptyBatch");
    await expect(anchor.connect(server).anchor(1, 3, ethers.ZeroHash, h("h1"))).to.be.revertedWithCustomError(anchor, "ZeroHash");

    await expect(anchor.connect(server).anchor(1, 3, h("r1"), h("h1"))).to.emit(anchor, "Anchored").withArgs(1, 1, 3, h("r1"), h("h1"));
    // The same range again (for example a retried transaction) is refused, so nothing is anchored twice.
    await expect(anchor.connect(server).anchor(1, 3, h("r1"), h("h1"))).to.be.revertedWithCustomError(anchor, "NotContiguous").withArgs(4);
    await expect(anchor.connect(server).anchor(4, 4, h("r2"), h("h2"))).to.emit(anchor, "Anchored").withArgs(2, 4, 4, h("r2"), h("h2"));
    expect([await anchor.lastSeq(), await anchor.batchCount()]).to.deep.equal([4n, 2n]);
  });

  it("defaults the writer to the deployer", async function () {
    const [deployer] = await ethers.getSigners();
    const anchor = await ethers.deployContract("ReliefAnchor", [ethers.ZeroAddress]);
    expect(await anchor.writer()).to.equal(deployer.address);
  });
});
