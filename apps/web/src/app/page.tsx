"use client";

import React, { useCallback, useEffect, useState, type FormEvent } from "react";
import { createWalletClient, custom, decodeEventLog, encodeFunctionData, isAddress, parseUnits, type Abi, type Address, type Hex } from "viem";
import { loadConfig, type Config } from "@/lib/config";
import { chainFor, loadSnapshot, publicClientFor, verifyDeployment, type Snapshot } from "@/lib/chain";
import { canWrite, formatAmount, proposalStatus, type Proposal } from "@/lib/dashboard";
import { CampaignCard } from "./campaign-card";
import { friendlyError } from "@/lib/errors";
import { hashFile, matchingHash, type ReceiptMode } from "@/lib/receipt";
import { treasuryAbi } from "@/lib/treasury-abi";
import { tokenAbi } from "@/lib/token-abi";
import { ProofExecution } from './proof-execution';
import { requireMatchingProposal, type ProofBundle } from '@/lib/zkp-proof';

type WalletProvider = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown>; on?: (event: string, callback: (...args: unknown[]) => void) => void; removeListener?: (event: string, callback: (...args: unknown[]) => void) => void };
declare global { interface Window { ethereum?: WalletProvider } }
type ReceiptMetadata = Record<string, { mode: ReceiptMode }>;
const configured = () => loadConfig({ NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID, NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
  NEXT_PUBLIC_TREASURY_ADDRESS: process.env.NEXT_PUBLIC_TREASURY_ADDRESS, NEXT_PUBLIC_TOKEN_ADDRESS: process.env.NEXT_PUBLIC_TOKEN_ADDRESS,
  NEXT_PUBLIC_VERIFIER_ADDRESS: process.env.NEXT_PUBLIC_VERIFIER_ADDRESS });
const dateTime = (seconds: bigint) => new Date(Number(seconds) * 1000).toLocaleString("vi-VN");
const positive = (value: string) => { const number = BigInt(value); if (number <= 0n) throw new Error("Giá trị phải lớn hơn 0."); return number; };

export default function Home() {
  const [config, setConfig] = useState<Config>(); const [snapshot, setSnapshot] = useState<Snapshot>();
  const [configError, setConfigError] = useState(""); const [loadError, setLoadError] = useState("");
  const [account, setAccount] = useState<Address>(); const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const [isApprover, setIsApprover] = useState(false); const [isProposer, setIsProposer] = useState(false);
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState(""); const [technicalError, setTechnicalError] = useState("");
  const [metadata, setMetadata] = useState<ReceiptMetadata>({});
  const [donateCampaign, setDonateCampaign] = useState("1"); const [donateAmount, setDonateAmount] = useState("");
  const [campaignURI, setCampaignURI] = useState(""); const [campaignRoot, setCampaignRoot] = useState("0");
  const [proposalCampaign, setProposalCampaign] = useState("1"); const [proposalPayout, setProposalPayout] = useState("");
  const [proposalAmount, setProposalAmount] = useState(""); const [allocationId, setAllocationId] = useState("");
  const [expiryDays, setExpiryDays] = useState("7"); const [receiptMode, setReceiptMode] = useState<ReceiptMode>("public-redacted");
  const [receiptHash, setReceiptHash] = useState<Hex>(); const [receiptReady, setReceiptReady] = useState(false);
  const [checkProposal, setCheckProposal] = useState("1"); const [checkHash, setCheckHash] = useState<Hex>();

  const refresh = useCallback(async (current: Config) => { setLoadError(""); try { await verifyDeployment(current); setSnapshot(await loadSnapshot(current)); }
    catch (error) { setSnapshot(undefined); setLoadError(error instanceof Error ? error.message : String(error)); } }, []);
  useEffect(() => { try { const current = configured(); setConfig(current); void refresh(current); }
    catch (error) { setConfigError(error instanceof Error ? error.message : String(error)); }
    fetch("/receipt-metadata.json").then((response) => response.ok ? response.json() : {}).then((value: ReceiptMetadata) => setMetadata(value)).catch(() => setMetadata({})); }, [refresh]);
  useEffect(() => { const provider = window.ethereum; if (!provider) return;
    const update = async () => { try { const [addresses, chain] = await Promise.all([provider.request({ method: "eth_accounts" }), provider.request({ method: "eth_chainId" })]);
      setAccount((addresses as Address[])[0]); setWalletChainId(Number(chain)); } catch { setAccount(undefined); setWalletChainId(null); } };
    const listener = () => { void update(); }; provider.on?.("accountsChanged", listener); provider.on?.("chainChanged", listener); void update();
    return () => { provider.removeListener?.("accountsChanged", listener); provider.removeListener?.("chainChanged", listener); }; }, []);
  useEffect(() => { if (!config || !account || walletChainId !== config.chainId || !snapshot) { setIsApprover(false); setIsProposer(false); return; }
    const client = publicClientFor(config);
    void Promise.all([client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "isApprover", args: [account] }),
      client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "PROPOSER_ROLE" }).then((role) =>
        client.readContract({ address: config.treasury, abi: treasuryAbi, functionName: "hasRole", args: [role, account] }))])
      .then(([approver, proposer]) => { setIsApprover(approver); setIsProposer(proposer); })
      .catch(() => { setIsApprover(false); setIsProposer(false); }); }, [account, config, snapshot, walletChainId]);
  const writesEnabled = Boolean(config && snapshot && account && canWrite(true, walletChainId, config.chainId, !loadError));
  const now = BigInt(Math.floor(Date.now() / 1000));

  async function connect() { if (!window.ethereum) { setNotice("Không tìm thấy ví EVM trong trình duyệt."); return; }
    try { const addresses = await window.ethereum.request({ method: "eth_requestAccounts" }) as Address[];
      setAccount(addresses[0]); setWalletChainId(Number(await window.ethereum.request({ method: "eth_chainId" }))); setNotice(""); }
    catch (error) { setNotice(friendlyError(error)); setTechnicalError(String(error)); } }

  async function send(to: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
    if (!config || !account || !writesEnabled || !window.ethereum) throw new Error("Ví, chain hoặc địa chỉ contract chưa được xác minh.");
    const data = encodeFunctionData({ abi, functionName, args }); const client = publicClientFor(config);
    const provider = window.ethereum;
    const checkWallet = async () => {
      const chain = Number(await provider.request({ method: 'eth_chainId' }));
      const accounts = await provider.request({ method: 'eth_accounts' }) as Address[];
      if (chain !== config.chainId || accounts[0]?.toLowerCase() !== account.toLowerCase()) throw new Error('Ví hoặc chain đã đổi. Hãy làm mới và thử lại.');
    };
    await verifyDeployment(config);
    await checkWallet();
    await client.call({ account, to, data });
    await checkWallet();
    const wallet = createWalletClient({ account, chain: chainFor(config), transport: custom(window.ethereum) });
    const hash = await wallet.sendTransaction({ account, to, data }); const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Giao dịch ${hash} thất bại.`);
    await refresh(config); setNotice(`Giao dịch thành công: ${hash}`); setTechnicalError(""); return receipt;
  }
  async function action(work: () => Promise<void>) { setBusy(true); setNotice(""); setTechnicalError("");
    try { await work(); } catch (error) { setNotice(friendlyError(error)); setTechnicalError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); } }
  async function donate(event: FormEvent) { event.preventDefault(); if (!config || !snapshot) return;
    await action(async () => { const amount = parseUnits(donateAmount, snapshot.tokenDecimals); if (amount <= 0n) throw new Error("Số lượng phải lớn hơn 0.");
      await send(config.token, tokenAbi as Abi, "approve", [config.treasury, amount]);
      await send(config.treasury, treasuryAbi as Abi, "donate", [positive(donateCampaign), config.token, amount]); }); }
  async function createCampaign(event: FormEvent) { event.preventDefault(); if (!config) return;
    await action(async () => { if (!campaignURI.trim()) throw new Error("Cần URI metadata không chứa PII.");
      await send(config.treasury, treasuryAbi as Abi, "createCampaign", [campaignURI.trim(), BigInt(campaignRoot)]); }); }
  async function createProposal(event: FormEvent) { event.preventDefault(); if (!config || !snapshot) return;
    await action(async () => { if (!receiptHash || !receiptReady) throw new Error("Cần file đã được xử lý và xác nhận chế độ receipt.");
      if (!isAddress(proposalPayout) || /^0x0{40}$/i.test(proposalPayout)) throw new Error("Địa chỉ nhận không hợp lệ.");
      const days = Number(expiryDays); if (!Number.isInteger(days) || days < 1 || days > 29) throw new Error("Hạn proposal phải từ 1 đến 29 ngày.");
      const amount = parseUnits(proposalAmount, snapshot.tokenDecimals); if (amount <= 0n) throw new Error("Số lượng phải lớn hơn 0.");
      const receipt = await send(config.treasury, treasuryAbi as Abi, "createProposal", [positive(proposalCampaign), config.token, proposalPayout,
        amount, receiptHash, positive(allocationId), BigInt(Math.floor(Date.now() / 1000) + days * 86400)]);
      for (const log of receipt.logs) { if (log.address.toLowerCase() !== config.treasury.toLowerCase()) continue;
        try { const decoded = decodeEventLog({ abi: treasuryAbi, data: log.data, topics: log.topics }); if (decoded.eventName !== "ProposalCreated") continue;
          const id = decoded.args.proposalId.toString(); const payload = { [id]: { mode: receiptMode } };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob);
          const link = document.createElement("a"); link.href = url; link.download = `receipt-metadata-${id}.json`; link.click(); URL.revokeObjectURL(url);
          setMetadata((previous) => ({ ...previous, ...payload })); setNotice(`Proposal #${id} đã tạo. Rà soát và xuất bản metadata receipt đã tải xuống.`); break;
        } catch { /* another event */ } }
    }); }
  async function proposalAction(name: "approveProposal" | "revokeApproval" | "cancelProposal", id: bigint) { if (!config) return;
    await action(async () => { await send(config.treasury, treasuryAbi as Abi, name, [id]); }); }
  async function executeProof(id: bigint, bundle: ProofBundle) {
    if (!config) return;
    await action(async () => {
      await verifyDeployment(config);
      const fresh = await loadSnapshot(config);
      const proposal = fresh.proposals.find(p => p.id === id);
      if (!fresh.privacyRequired) throw new Error('Deployment không yêu cầu proof; không trình bày no-proof mode là ZKP.');
      if (!proposal || proposal.status !== 0 || fresh.paused || proposal.approvalCount < fresh.threshold) throw new Error('Proposal chưa đủ điều kiện giải ngân.');
      requireMatchingProposal(bundle, proposal);
      setNotice('Đang mô phỏng execute trên chain. Ví chỉ được yêu cầu ký nếu mô phỏng thành công.');
      await send(config.treasury, treasuryAbi as Abi, 'executeProposal', [id, bundle.proof, bundle.signals]);
    });
  }
  async function selectFile(file: File | undefined, setter: (hash: Hex | undefined) => void) { setter(undefined); if (!file) return;
    try { setter(await hashFile(file)); } catch (error) { setNotice(friendlyError(error)); } }
  const selectedProposal = snapshot?.proposals.find((proposal) => proposal.id.toString() === checkProposal);

  return <main className="dashboard">
    <header className="hero"><div><p className="eyebrow">DASHBOARD / BLOCKCHAIN</p><h1>Minh bạch từ mỗi đóng góp.</h1>
      <p>Dữ liệu tiền và phê duyệt được đọc từ blockchain. Chỉ dùng token thử nghiệm và dữ liệu tổng hợp.</p></div>
      <div className="wallet-box"><button onClick={() => void connect()}>{account ? `${account.slice(0, 8)}…${account.slice(-6)}` : "Kết nối ví EVM"}</button>
        <p>{account ? `Chain ví: ${walletChainId ?? "?"}` : "Xem công khai không cần ví"}</p></div></header>
    <aside className="warning">ZKP: <strong>{snapshot?.privacyRequired ? 'Deployment yêu cầu proof khi giải ngân.' : 'Chưa có deployment yêu cầu proof được xác minh.'}</strong> Chọn proof trong proposal để kiểm tra và gửi giao dịch. Không dùng tiền thật hoặc PII.</aside>
    <div className="overview-metrics" aria-label="Tổng quan dữ liệu blockchain">
      <div><span>Tổng quyên góp on-chain</span><strong>{snapshot ? formatAmount(snapshot.campaigns.reduce((sum, campaign) => sum + campaign.totalReceived, 0n), snapshot.tokenDecimals) : "—"}</strong><small>{snapshot?.tokenSymbol ?? "Chưa có dữ liệu"}</small></div>
      <div><span>Đã giải ngân</span><strong>{snapshot ? formatAmount(snapshot.campaigns.reduce((sum, campaign) => sum + campaign.totalDisbursed, 0n), snapshot.tokenDecimals) : "—"}</strong><small>{snapshot?.tokenSymbol ?? "Chưa có dữ liệu"}</small></div>
      <div><span>Chiến dịch</span><strong>{snapshot?.campaigns.length ?? "—"}</strong><small>Được ghi nhận trên blockchain</small></div>
      <div><span>Ngưỡng phê duyệt</span><strong>{snapshot?.threshold.toString() ?? "—"}</strong><small>Số thành viên tối thiểu duyệt chi</small></div>
    </div>
    <section className="network"><h2>Mạng và địa chỉ</h2>
      {config ? <><p>Chain dự kiến: <strong>{config.chainId}</strong> · RPC: <code>{config.rpcUrl}</code></p><p>Treasury: <code>{config.treasury}</code></p>
        <p>Token: <code>{config.token}</code></p><p>Verifier: <code>{config.verifier ?? "không cấu hình"}</code></p></> : <p>Chưa có cấu hình deployment.</p>}
      {configError && <p role="alert" className="error">{configError}</p>}{loadError && <p role="alert" className="error">{loadError}</p>}
      {account && config && walletChainId !== config.chainId && <p role="alert" className="error">Ví ở sai chain. Thao tác ghi đã bị khóa.</p>}
      {snapshot && <p>Block #{snapshot.blockNumber.toString()} · Treasury thực có: {formatAmount(snapshot.treasuryBalance, snapshot.tokenDecimals)} {snapshot.tokenSymbol} · {snapshot.paused ? "Tạm dừng" : "Hoạt động"}</p>}
      <button disabled={!config || busy} onClick={() => config && void refresh(config)}>Làm mới từ blockchain</button></section>
    {notice && <div className="notice" role="status">{notice}{technicalError && <details><summary>Chi tiết kỹ thuật</summary><pre>{technicalError}</pre></details>}</div>}
    <section><h2>Campaigns</h2>{!snapshot && <p>Đang chờ dữ liệu chain hợp lệ.</p>}{snapshot?.campaigns.length === 0 && <p>Chưa có campaign.</p>}
      <div className="cards">{snapshot?.campaigns.map((campaign) => <CampaignCard key={campaign.id.toString()} campaign={campaign} decimals={snapshot.tokenDecimals} symbol={snapshot.tokenSymbol} />)}</div></section>
    <section><h2>Proposals</h2>{snapshot?.proposals.length === 0 && <p>Chưa có proposal.</p>}
      <div className="cards">{snapshot?.proposals.map((proposal) => <ProposalCard key={proposal.id.toString()} proposal={proposal} snapshot={snapshot} mode={metadata[proposal.id.toString()]?.mode}
        now={now} account={account} writesEnabled={writesEnabled && !busy} isApprover={isApprover} isProposer={isProposer} onAction={proposalAction} onExecute={executeProof} />)}</div></section>
    <section><h2>Lịch sử donation events</h2>{snapshot?.donations.length === 0 && <p>Chưa có donation.</p>}
      <ul className="event-list">{snapshot?.donations.map((donation, index) => <li key={`${donation.tx}-${index}`}>
        Campaign #{donation.campaignId.toString()} · {formatAmount(donation.amount, snapshot.tokenDecimals)} {snapshot.tokenSymbol} · donor <code>{donation.donor}</code> · tx <code>{donation.tx}</code></li>)}</ul></section>
    <section><h2>Thao tác trên test chain</h2><div className="forms"><form onSubmit={(event) => void donate(event)}><h3>Donate</h3>
      <label>Campaign ID<input value={donateCampaign} onChange={(event) => setDonateCampaign(event.target.value)} inputMode="numeric" required /></label>
      <label>Số lượng {snapshot?.tokenSymbol ?? "token"}<input value={donateAmount} onChange={(event) => setDonateAmount(event.target.value)} inputMode="decimal" required /></label>
      <p>Ví ký approve đúng số lượng, rồi ký donate.</p><button disabled={!writesEnabled || busy || snapshot?.paused}>Approve token và donate</button></form>
      {isProposer && <><form onSubmit={(event) => void createCampaign(event)}><h3>Tạo campaign</h3>
        <label>Metadata URI không chứa PII<input value={campaignURI} onChange={(event) => setCampaignURI(event.target.value)} required /></label>
        <label>Beneficiary root<input value={campaignRoot} onChange={(event) => setCampaignRoot(event.target.value)} inputMode="numeric" required /></label>
        <button disabled={!writesEnabled || busy}>Tạo campaign</button></form>
      <form onSubmit={(event) => void createProposal(event)}><h3>Tạo proposal</h3>
        <label>Campaign ID<input value={proposalCampaign} onChange={(event) => setProposalCampaign(event.target.value)} inputMode="numeric" required /></label>
        <label>Payout address<input value={proposalPayout} onChange={(event) => setProposalPayout(event.target.value)} required /></label>
        <label>Số lượng {snapshot?.tokenSymbol ?? "token"}<input value={proposalAmount} onChange={(event) => setProposalAmount(event.target.value)} inputMode="decimal" required /></label>
        <label>Allocation ID ngẫu nhiên<input value={allocationId} onChange={(event) => setAllocationId(event.target.value)} inputMode="numeric" required /></label>
        <label>Hết hạn sau (1–29 ngày)<input value={expiryDays} onChange={(event) => setExpiryDays(event.target.value)} inputMode="numeric" required /></label>
        <label>Receipt mode<select value={receiptMode} onChange={(event) => { setReceiptMode(event.target.value as ReceiptMode); setReceiptReady(false); }}>
          <option value="public-redacted">public-redacted</option><option value="private-encrypted">private-encrypted</option></select></label>
        <label>File đã che PII hoặc mã hóa; hash cục bộ<input type="file" onChange={(event) => { setReceiptReady(false); void selectFile(event.target.files?.[0], setReceiptHash); }} required /></label>
        {receiptHash && <p>SHA-256: <code>{receiptHash}</code></p>}
        <label className="checkbox"><input type="checkbox" checked={receiptReady} onChange={(event) => setReceiptReady(event.target.checked)} /> Tôi đã xác nhận file được che PII hoặc mã hóa trước khi chọn.</label>
        <button disabled={!writesEnabled || busy || !receiptHash || !receiptReady}>Tạo proposal</button>
        <p>File không được upload. Metadata chế độ receipt được tải về dạng JSON để rà soát và xuất bản.</p></form></>}</div></section>
    <section><h2>Kiểm tra receipt commitment tại máy</h2><p>Chọn proposal và file từ nguồn tin cậy. File chỉ được hash trong trình duyệt.</p>
      <label>Proposal ID<select value={checkProposal} onChange={(event) => { setCheckProposal(event.target.value); setCheckHash(undefined); }}>
        {snapshot?.proposals.map((proposal) => <option key={proposal.id.toString()} value={proposal.id.toString()}>#{proposal.id.toString()}</option>)}</select></label>
      <label>File cần kiểm tra<input type="file" onChange={(event) => void selectFile(event.target.files?.[0], setCheckHash)} /></label>
      {selectedProposal && <p>Commitment trên chain: <code>{selectedProposal.receiptCommitment}</code></p>}
      {checkHash && selectedProposal && <p role="status">{matchingHash(checkHash, selectedProposal.receiptCommitment) ? "Hash khớp" : "Hash không khớp"}: <code>{checkHash}</code></p>}
      <p><strong>Hash khớp chỉ chứng minh tính toàn vẹn của đúng byte file, không chứng minh nội dung hoặc sự kiện ngoài đời là thật.</strong></p></section>
    <footer>Địa chỉ và số tiền trên blockchain có thể bị liên kết. Nên dùng payout address riêng cho mỗi allocation. ZKP không bảo đảm ẩn danh toàn bộ dòng tiền hoặc tính đúng đắn của dữ liệu ngoài đời.</footer>
  </main>;
}

function ProposalCard({ proposal, snapshot, mode, now, account, writesEnabled, isApprover, isProposer, onAction, onExecute }: {
  proposal: Proposal; snapshot: Snapshot; mode?: ReceiptMode; now: bigint; account?: Address; writesEnabled: boolean; isApprover: boolean; isProposer: boolean;
  onAction: (name: "approveProposal" | "revokeApproval" | "cancelProposal", id: bigint) => Promise<void>;
  onExecute: (id: bigint, bundle: ProofBundle) => Promise<void>;
}) { const pending = proposal.status === 0 && now <= proposal.expiresAt;
  const mine = Boolean(account && proposal.approvers.some((approver) => approver.toLowerCase() === account.toLowerCase()));
  return <article className="card"><h3>Proposal #{proposal.id.toString()} <span className="badge">{proposalStatus(proposal.status, proposal.expiresAt, now)}</span></h3>
    <div className="two-column"><p>Campaign: #{proposal.campaignId.toString()}</p><p>Amount: {formatAmount(proposal.amount, snapshot.tokenDecimals)} {snapshot.tokenSymbol}</p>
      <p>Token: <code>{proposal.token}</code></p><p>Payout: <code>{proposal.payoutAddress}</code></p>
      <p>Expiry: {dateTime(proposal.expiresAt)}</p><p>Approvals: <strong>{proposal.approvalCount}/{snapshot.threshold}</strong></p></div>
    <p>Receipt commitment: <code>{proposal.receiptCommitment}</code></p><p>Receipt mode: <strong>{mode ?? "chưa công bố trong off-chain metadata"}</strong></p>
    <p>ZKP: <strong>{snapshot.privacyRequired ? (proposal.status === 1 ? 'Đã giải ngân trên deployment yêu cầu proof' : 'Proof bắt buộc khi execute; chưa xác nhận giải ngân') : 'Không áp dụng — local no-proof mode'}</strong></p>
    {snapshot.privacyRequired && proposal.status === 0 && <ProofExecution proposal={proposal}
      disabled={!writesEnabled || !pending || snapshot.paused || proposal.approvalCount < snapshot.threshold}
      onExecute={onExecute} />}
    <p>Approvers đang duyệt:</p><ul>{proposal.approvers.length ? proposal.approvers.map((approver) => <li key={approver}><code>{approver}</code></li>) : <li>Chưa có</li>}</ul>
    {!proposal.historyMatchesState && <p className="error">Approval/execution events không khớp state tại block đã đọc.</p>}
    {proposal.executionTx && <p>Execution tx: <code>{proposal.executionTx}</code></p>}
    <div className="actions">{isApprover && pending && <button disabled={!writesEnabled} onClick={() => void onAction(mine ? "revokeApproval" : "approveProposal", proposal.id)}>{mine ? "Revoke" : "Approve"}</button>}
      {isProposer && proposal.status === 0 && <button disabled={!writesEnabled} onClick={() => void onAction("cancelProposal", proposal.id)}>Cancel</button>}</div></article>;
}
