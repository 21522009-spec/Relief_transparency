import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ethers } from 'hardhat';

// New isolated treasury; never resets a node or overwrites existing deployments.
async function main() {
  if ((await ethers.provider.getNetwork()).chainId !== 31337n) throw new Error('Local chain 31337 only.');
  const [admin, proposer, guardian, a, b, c, d, e, donor] = await ethers.getSigners();
  const s = (JSON.parse(readFileSync(resolve(__dirname, '../../circuits/test-vectors/public.synthetic.json'), 'utf8')) as string[]).map(BigInt);
  if (s.length !== 7 || s[1] !== 7n || s[2] !== 1n) throw new Error('Unexpected demo fixture.');
  const generated = await ethers.deployContract('Groth16Verifier');
  await generated.waitForDeployment();
  const adapter = await ethers.deployContract('ReliefVerifierAdapter', [await generated.getAddress()]);
  await adapter.waitForDeployment();
  const token = await ethers.deployContract('MockVND', [admin.address]);
  await token.waitForDeployment();
  const treasury = await ethers.deployContract('ReliefTreasury', [admin.address, proposer.address, guardian.address,
    [a.address, b.address, c.address, d.address, e.address], 3, await token.getAddress(), await adapter.getAddress(), true]);
  await treasury.waitForDeployment();
  for (let i=0; i<7; i++) await (await treasury.connect(proposer).createCampaign('ipfs://synthetic-demo-no-personal-data', s[0])).wait();
  await (await token.mint(donor.address, s[4])).wait();
  await (await token.connect(donor).approve(await treasury.getAddress(), s[4])).wait();
  await (await treasury.connect(donor).donate(7, await token.getAddress(), s[4])).wait();
  const block = await ethers.provider.getBlock('latest');
  if (!block) throw new Error('Missing latest block');
  await (await treasury.connect(proposer).createProposal(7, await token.getAddress(), ethers.getAddress(ethers.toBeHex(s[3],20)),
    s[4], ethers.sha256(ethers.toUtf8Bytes('synthetic redacted receipt')), s[5], block.timestamp + 86400)).wait();
  // Stop at 2/3: the user signs the third approval and execution in the UI.
  await (await treasury.connect(a).approveProposal(1)).wait();
  await (await treasury.connect(b).approveProposal(1)).wait();
  console.log(JSON.stringify({ chainId:31337, token:await token.getAddress(), treasury:await treasury.getAddress(),
    verifier:await adapter.getAddress(), privacyRequired:true, proposalId:1, approvals:'2/3',
    thirdApprover:c.address, proof:'packages/circuits/test-vectors/proof.synthetic.json',
    publicSignals:'packages/circuits/test-vectors/public.synthetic.json' },null,2));
}
main().catch(error => { console.error(error); process.exitCode=1; });
