"use client";

import Link from "next/link";
import Image from "next/image";
import QRCode from "qrcode";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "./donate.module.css";
import { confirmationText, pollDonation, type ConfirmationSource } from "../../lib/fiat-ui";

type Donation = { id: string; lookupToken: string; campaignId: string; amountVnd: string; status: "pending" | "confirmed" | "rejected"; transferContent: string; createdAt: string; confirmedAt: string | null; confirmationSource: ConfirmationSource };
type Campaign = { id: string; name: string; bank: string; holder: string; lastFour: string };
const legacyCampaignId = 'relief-demo';
type Summary = { mode: "mock"; campaignId: string; confirmedAmountVnd: string; confirmedCount: number; pendingCount: number };
type Payment = { mode: 'mock' | 'vietqr-test' | 'unavailable'; qrPayload?: string; qrUrl?: string; warning: string; bank?: string; va?: string };
type PaymentConfig = { mode: 'test'; liveEnabled: false; qrMode: 'mock' | 'vietqr-test'; minimumVnd: number; maximumVnd: number };
const money = (amount: string) => `${new Intl.NumberFormat("vi-VN").format(BigInt(amount))} ₫`;
const statusText = (status: Donation["status"]) => status === "confirmed" ? "Đã xác nhận mô phỏng" : status === "rejected" ? "Đã từ chối" : "Đang chờ đối soát · chưa thanh toán";

export default function DonatePage() {
  const [amount, setAmount] = useState(50000);
  const [donation, setDonation] = useState<Donation | null>(null);
  const [qr, setQr] = useState("");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [configError, setConfigError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/fiat/config', { cache: 'no-store', signal: controller.signal }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Không tải được cấu hình thanh toán test.');
      if (!controller.signal.aborted) setPaymentConfig(body);
    }).catch(reason => { if (!controller.signal.aborted) setConfigError(reason instanceof Error ? reason.message : 'Không tải được cấu hình test.'); });
    return () => controller.abort();
  }, []);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignError, setCampaignError] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [receiptCampaign, setReceiptCampaign] = useState<Campaign | null>(null);
  const [summaries, setSummaries] = useState<Record<string, Summary | null>>({});
  const campaign = campaigns.find(item => item.id === campaignId);
  const summary = summaries[campaignId];
  const custom = !!campaign && campaign.id !== legacyCampaignId;
  const minimum = custom ? 1 : (paymentConfig?.minimumVnd ?? 1);
  const maximum = custom ? 1000000000 : (paymentConfig?.maximumVnd ?? 1000000000);
  useEffect(() => {
    const controller = new AbortController();
    const selected = new URLSearchParams(window.location.search).get("campaign");
    void fetch("/api/fiat/campaigns", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Không tải được danh sách đợt quyên góp.");
      const list: Campaign[] = (await response.json()).campaigns;
      if (!controller.signal.aborted) {
        setCampaigns(list);
        setCampaignId(current => current || (selected && list.some(item => item.id === selected) ? selected : ''));
      }
    }).catch(() => { if (!controller.signal.aborted) setCampaignError("Không tải được danh sách đợt quyên góp. Hãy tải lại trang."); });
    return () => controller.abort();
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [pollError, setPollError] = useState(false);
  const showPayment = useCallback(async (value: Payment) => {
    setPayment(value); setQrFailed(false);
    if (value.mode === 'mock' && value.qrPayload) {
      setQr(await QRCode.toDataURL(value.qrPayload, { width: 240, margin: 2, color: { dark: '#16322c', light: '#ffffff' } }));
    } else setQr(value.mode === 'vietqr-test' ? value.qrUrl ?? '' : '');
  }, []);

  const refreshSummary = useCallback(async (id: string, signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/fiat/summary?campaignId=${encodeURIComponent(id)}`, { cache: "no-store", signal });
      if (!response.ok) throw new Error();
      const value: Summary = await response.json();
      if (value.campaignId === id && !signal?.aborted) setSummaries(prev => ({ ...prev, [id]: value }));
    } catch { if (!signal?.aborted) setSummaries(prev => ({ ...prev, [id]: null })); }
  }, []);
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    void refreshSummary(campaignId, controller.signal);
    return () => controller.abort();
  }, [campaignId, refreshSummary]);
  const lookup = useCallback(async (value: string) => {
    setLoading(true); setError(""); setDonation(null); setQr(""); setPayment(null);
    try {
      const response = await fetch(`/api/fiat/donations/${encodeURIComponent(value)}`, { cache: "no-store" });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không tìm thấy yêu cầu donation.");
      setDonation(body.donation); setReceiptCampaign(body.campaign ?? null); setCampaignId(body.donation.campaignId); setToken(value);
      void refreshSummary(body.donation.campaignId);
      await showPayment(body.payment);
      window.history.replaceState({}, "", `/donate?token=${encodeURIComponent(value)}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể tra cứu donation."); }
    finally { setLoading(false); }
  }, [refreshSummary, showPayment]);
  useEffect(() => { const params = new URLSearchParams(window.location.search); const lookupToken = params.get("token"); if (lookupToken) void lookup(lookupToken); }, [lookup]);
  const currentId = donation?.id;
  const currentStatus = donation?.status;
  useEffect(() => {
    setPollError(false);
    if (!currentId || currentStatus !== 'pending' || !token) return;
    return pollDonation<Donation>({
      visible: () => document.visibilityState === 'visible',
      read: async (signal) => {
        const response = await fetch(`/api/fiat/donations/${encodeURIComponent(token)}`, { cache: 'no-store', signal });
        if (!response.ok) throw new Error('Lookup failed');
        const body = await response.json();
        if (body.donation?.id !== currentId) throw new Error('Unexpected donation');
        return body.donation;
      },
      update: (value) => {
        setDonation(previous => previous?.id === currentId ? value : previous);
        setPollError(false);
        if (value.status !== 'pending') void refreshSummary(value.campaignId);
      },
      failed: () => setPollError(true),
    });
  }, [currentId, currentStatus, token, refreshSummary]);

  async function createDonation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!campaign || (!custom && !paymentConfig)) return; setLoading(true); setError(""); setDonation(null); setQr(""); setPayment(null);
    try {
      const response = await fetch("/api/fiat/donations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId: campaign.id, amountVnd: String(amount) }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không tạo được yêu cầu.");
      setDonation(body.donation); setReceiptCampaign(body.campaign ?? null); setToken(body.donation.lookupToken);
      await showPayment(body.payment);
      window.history.replaceState({}, "", `/donate?token=${encodeURIComponent(body.donation.lookupToken)}`);
      void refreshSummary(campaign.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tạo được yêu cầu donation."); }
    finally { setLoading(false); }
  }

  return <main className={styles.page}>
    <header className={styles.topbar}><Link className={styles.brand} href="/">← Relief Transparency</Link><span className={styles.mode}>Cứu trợ thiên tai — mô phỏng</span></header>
    <section className={styles.hero}><div><p className={styles.kicker}>ỦNG HỘ KHÔNG CẦN VÍ</p><h1>Gửi hỗ trợ<br />theo cách đơn giản.</h1><p>Tạo yêu cầu donation VND và nhận mã tra cứu. Không cần kết nối ví hay cung cấp thông tin cá nhân.</p></div>
      <aside className={styles.notice} role="note"><strong>Chế độ mô phỏng · không nhận tiền thật</strong><p>Chỉ dùng QR demo hoặc VietQR gắn VA giả lập. Không quét bằng app ngân hàng để chuyển tiền thật. Xem loại QR và hướng dẫn ở từng yêu cầu.</p></aside></section>

    <section className={styles.content}>
      <div className={styles.panel}><p className={styles.kicker}>TẠO YÊU CẦU</p><h2>Chọn đợt và số tiền ủng hộ</h2>
        <form onSubmit={(event) => void createDonation(event)}>
          <label htmlFor="campaign">Đợt quyên góp</label>
          <select id="campaign" className={styles.campaignPicker} required value={campaignId} disabled={loading || !campaigns.length} onChange={(event) => setCampaignId(event.target.value)}>
            <option value="">{campaigns.length ? 'Chọn đợt quyên góp' : 'Chưa tải danh sách đợt'}</option>
            {campaigns.map(item => <option key={item.id} value={item.id}>{item.name}{item.lastFour ? ` · ${item.bank} · •••• ${item.lastFour} · ${item.holder} · Mã đợt ${item.id.slice(0, 8).toUpperCase()}` : ''}</option>)}
          </select>
          {campaignError && <p role="alert" className={styles.error}>{campaignError}</p>}
          {custom && <p className={styles.hint}>Tài khoản Test: {campaign.holder} · {campaign.bank} · •••• {campaign.lastFour}. Không chuyển tiền thật.</p>}
          <label htmlFor="amount">Số tiền (VND)</label><div className={styles.amount}><input id="amount" type="number" min={minimum} max={maximum} step="1" required value={amount} onChange={(event) => setAmount(Number(event.target.value))} /><span>₫</span></div>
          <p className={styles.hint}>{custom || paymentConfig ? `Từ ${money(String(minimum))} đến ${money(String(maximum))} · ${!custom && paymentConfig?.qrMode === 'vietqr-test' ? 'VietQR VA giả lập' : 'QR demo cục bộ'}` : 'Đang kiểm tra cấu hình test…'}</p>
          {configError && !custom && <p role="alert" className={styles.error}>{configError} Tạo yêu cầu đang bị khóa; hãy kiểm tra cấu hình rồi tải lại trang.</p>}
          <button className={styles.primary} disabled={loading || !campaign || (!custom && !paymentConfig) || !Number.isInteger(amount) || amount < minimum || amount > maximum}>{loading ? "Đang xử lý…" : "Tạo yêu cầu mô phỏng"}</button>
        </form>
      </div>
      <div className={styles.panel + " " + styles.stats}><p className={styles.kicker}>SỔ GHI NHẬN FIAT DEMO</p><h2>Tổng quan đợt quyên góp</h2>{campaign && <p>{campaign.name}</p>}
        {summary ? <><strong className={styles.total}>{money(summary.confirmedAmountVnd)}</strong><p>Đã xác nhận mô phỏng</p><div className={styles.statrow}><span>{summary.confirmedCount} yêu cầu xác nhận</span><span>{summary.pendingCount} đang chờ</span></div></> : <p>{campaignId ? (summary === null ? 'Chưa tải được số liệu. Vui lòng làm mới trang.' : 'Đang tải số liệu…') : 'Chọn một đợt để xem số liệu.'}</p>}
        <p className={styles.hint}>Sổ fiat mô phỏng riêng biệt, không phải số dư hay giao dịch rVND trên blockchain.</p>
      </div>
    </section>

    {error && <p className={styles.error} role="alert">{error}</p>}
    {loading && <p className={styles.loading} role="status">Đang tra cứu yêu cầu…</p>}
    {donation && <section className={styles.receipt} aria-live="polite"><div><p className={styles.kicker}>YÊU CẦU {donation.id}</p><h2>{statusText(donation.status)}</h2>
        {receiptCampaign && <p><strong>{receiptCampaign.name}</strong>{receiptCampaign.lastFour ? ` · ${receiptCampaign.holder} · ${receiptCampaign.bank} · •••• ${receiptCampaign.lastFour}` : ''}</p>}
        <p className={styles.receiptAmount}>{money(donation.amountVnd)}</p><p>Mã nội dung demo</p><code>{donation.transferContent}</code>
        {payment?.mode === 'vietqr-test' && <><p>BIDV · VA giả lập: <code>{payment.va}</code></p><p>Ảnh QR được tải từ dịch vụ VietQR của SePay với VA giả lập, số tiền và mã demo. Không gửi tên, STK chính hoặc mã tra cứu riêng tư.</p><p>Trong SePay Test mode, dùng chức năng mô phỏng chuyển khoản với VA và mã trên. QR không phải bằng chứng đã thanh toán.</p></>}
        <p className={styles.pending}>{donation.status === "pending" ? "Yêu cầu đang chờ đối soát; chưa phải khoản thanh toán đã nhận." : donation.status === "confirmed" ? confirmationText(donation.confirmationSource) : "Yêu cầu đã bị từ chối trong sổ mô phỏng; không có khoản thanh toán thật được xử lý."}</p>
        {donation.status === 'pending' && <p role="status">{pollError ? 'Chưa kết nối được máy chủ. Giữ nguyên trạng thái gần nhất và tự thử lại; bạn có thể làm mới thủ công.' : 'Tự kiểm tra mỗi 5 giây khi tab đang mở. Không cần gửi lại giao dịch.'}</p>}
        <p className={styles.tokenLabel}>Mã tra cứu riêng tư · hãy giữ kín</p><code className={styles.token}>{token}</code>
        <p><Link className={styles.lookup} href={`/donate?token=${encodeURIComponent(token)}`}>Lưu liên kết tra cứu yêu cầu ↗</Link></p>
        <p className={styles.privateLink}>Liên kết chứa mã tra cứu riêng tư. Chỉ chia sẻ với người cần xem yêu cầu này.</p>
        <button className={styles.refresh} disabled={loading} onClick={() => { void lookup(token); }}>Làm mới trạng thái</button></div>
      <div className={styles.qr}>{qr && !qrFailed && <Image src={qr} unoptimized width={240} height={240} referrerPolicy="no-referrer" onError={() => setQrFailed(true)} alt={payment?.mode === 'vietqr-test' ? 'VietQR tài khoản giả lập, không chuyển tiền thật' : 'QR chứa mã demo, không dùng để chuyển tiền'} />}{qrFailed && <p role="alert">Chưa tải được ảnh QR. Không tạo lại yêu cầu; dùng mã và thông tin mô phỏng bên cạnh.</p>}<strong>{payment?.warning}</strong></div>
    </section>}
    <section className={styles.lookupPanel}><div><p className={styles.kicker}>ĐÃ CÓ MÃ TRA CỨU?</p><h2>Kiểm tra trạng thái</h2><p>Dán mã tra cứu đã nhận để xem lại yêu cầu và trạng thái đối soát.</p></div>
      <LookupForm onLookup={(value) => void lookup(value)} loading={loading} /></section>
    <footer className={styles.footer}><span>Không có MoMo API · không có chuyển khoản thật · không ghi giao dịch blockchain.</span><Link href="/admin/payments">Khu vực đối soát mô phỏng dành cho quản trị viên →</Link></footer>
  </main>;
}

function LookupForm({ onLookup, loading }: { onLookup: (token: string) => void; loading: boolean }) {
  const [value, setValue] = useState("");
  return <form className={styles.lookupForm} onSubmit={(event) => { event.preventDefault(); if (value.trim()) onLookup(value.trim()); }}>
    <label htmlFor="lookup-token">Mã tra cứu</label><input id="lookup-token" value={value} onChange={(event) => setValue(event.target.value)} placeholder="Dán mã tra cứu" autoComplete="off" required />
    <button disabled={loading || !value.trim()}>Tra cứu</button>
  </form>;
}

