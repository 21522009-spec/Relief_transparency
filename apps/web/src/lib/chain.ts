import { createPublicClient, defineChain, http, type Address, type Hex } from "viem";
import { treasuryAbi } from "./treasury-abi";
import { tokenAbi } from "./token-abi";
import { activeApprovers, type Campaign, type Donation, type Proposal } from "./dashboard";
import type { Config } from "./config";

export function chainFor(config: Config) {
  return defineChain({ id: config.chainId, name: `Configured chain ${config.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [config.rpcUrl] } } });
}

export function publicClientFor(config: Config) {
  return createPublicClient({ chain: chainFor(config), transport: http(config.rpcUrl) });
}

export type Snapshot = {
  campaigns: Campaign[];
  proposals: Proposal[];
  donations: Donation[];
  treasuryBalance: bigint;
  tokenSymbol: string;
  tokenDecimals: number;
  threshold: number;
  privacyRequired: boolean;
  paused: boolean;
  blockNumber: bigint;
};

export async function verifyDeployment(config: Config): Promise<void> {
  const client = publicClientFor(config);
  const rpcChainId = await client.getChainId();
  if (rpcChainId !== config.chainId) throw new Error(`RPC đang ở chain ${rpcChainId}, dự kiến ${config.chainId}.`);
  const [treasuryCode, tokenCode, onchainToken, onchainVerifier, privacyRequired] = await Promise.all([
    client.getBytecode({ address: config.treasury }),
    client.getBytecode({ address: config.token }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "supportedToken" }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "verifier" }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "privacyRequired" }),
  ]);
  if (!treasuryCode || !tokenCode) throw new Error("Không tìm thấy bytecode tại địa chỉ treasury hoặc token đã cấu hình.");
  if (onchainToken.toLowerCase() !== config.token.toLowerCase()) throw new Error("Token của treasury khác địa chỉ token đã cấu hình.");
  if (config.verifier && onchainVerifier.toLowerCase() !== config.verifier.toLowerCase()) throw new Error("Verifier của treasury khác địa chỉ đã cấu hình.");
  if (privacyRequired && (!config.verifier || !await client.getBytecode({ address: config.verifier }))) {
    throw new Error("Deployment yêu cầu privacy nhưng chưa xác minh địa chỉ/bytecode verifier.");
  }
}

export async function loadSnapshot(config: Config): Promise<Snapshot> {
  const client = publicClientFor(config);
  const blockNumber = await client.getBlockNumber();
  const [nextCampaignId, nextProposalId, threshold, privacyRequired, paused, treasuryBalance, tokenSymbol, tokenDecimals,
    donationLogs, approvalLogs, revocationLogs, executionLogs] = await Promise.all([
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "nextCampaignId", blockNumber }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "nextProposalId", blockNumber }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "APPROVAL_THRESHOLD", blockNumber }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "privacyRequired", blockNumber }),
    client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "paused", blockNumber }),
    client.readContract({ address: config.token, abi: tokenAbi, functionName: "balanceOf", args: [config.treasury], blockNumber }),
    client.readContract({ address: config.token, abi: tokenAbi, functionName: "symbol", blockNumber }),
    client.readContract({ address: config.token, abi: tokenAbi, functionName: "decimals", blockNumber }),
    client.getContractEvents({ address: config.treasury, abi: treasuryAbi, eventName: "DonationReceived", fromBlock: 0n, toBlock: blockNumber }),
    client.getContractEvents({ address: config.treasury, abi: treasuryAbi, eventName: "ProposalApproved", fromBlock: 0n, toBlock: blockNumber }),
    client.getContractEvents({ address: config.treasury, abi: treasuryAbi, eventName: "ProposalApprovalRevoked", fromBlock: 0n, toBlock: blockNumber }),
    client.getContractEvents({ address: config.treasury, abi: treasuryAbi, eventName: "ProposalExecuted", fromBlock: 0n, toBlock: blockNumber }),
  ]);
  const donations: Donation[] = donationLogs.map((log) => ({ campaignId: log.args.campaignId!, donor: log.args.donor!, amount: log.args.amount!, tx: log.transactionHash! }));
  const campaigns: Campaign[] = await Promise.all(Array.from({ length: Number(nextCampaignId - 1n) }, async (_, index) => {
    const id = BigInt(index + 1);
    const [tuple, remaining] = await Promise.all([
      client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "campaigns", args: [id], blockNumber }),
      client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "remainingCampaignBalance", args: [id], blockNumber }),
    ]);
    return { id, metadataURI: tuple[0], totalReceived: tuple[1], totalDisbursed: tuple[2], activeBeneficiaryRoot: tuple[3], createdAt: tuple[4], active: tuple[5], remaining,
      eventDonationTotal: donations.filter((donation) => donation.campaignId === id).reduce((sum, donation) => sum + donation.amount, 0n) };
  }));
  const approvalEvents = [...approvalLogs.map((log) => ({ proposalId: log.args.proposalId!, approver: log.args.approver!, approved: true, blockNumber: log.blockNumber!, logIndex: log.logIndex! })),
    ...revocationLogs.map((log) => ({ proposalId: log.args.proposalId!, approver: log.args.approver!, approved: false, blockNumber: log.blockNumber!, logIndex: log.logIndex! }))]
    .sort((a, b) => a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1);
  const executionTx = new Map(executionLogs.map((log) => [log.args.proposalId!.toString(), log.transactionHash!]));
  const proposals: Proposal[] = await Promise.all(Array.from({ length: Number(nextProposalId - 1n) }, async (_, index) => {
    const id = BigInt(index + 1);
    const tuple = await client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "proposals", args: [id], blockNumber });
    const approvers = activeApprovers(approvalEvents, id);
    const onchainApprovals = await Promise.all(approvers.map((approver) => client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "hasApproved", args: [id, approver], blockNumber })));
    return { id, campaignId: tuple[0], token: tuple[1] as Address, payoutAddress: tuple[2] as Address, amount: tuple[3], receiptCommitment: tuple[4] as Hex,
      beneficiaryRoot: tuple[5], allocationId: tuple[6], createdAt: tuple[7], expiresAt: tuple[8], approvalCount: tuple[9], status: tuple[10],
      approvers, executionTx: executionTx.get(id.toString()), historyMatchesState: approvers.length === tuple[9] && onchainApprovals.every(Boolean) && (tuple[10] !== 1 || executionTx.has(id.toString())) };
  }));
  return { campaigns, proposals, donations, treasuryBalance, tokenSymbol, tokenDecimals, threshold, privacyRequired, paused, blockNumber };
}
