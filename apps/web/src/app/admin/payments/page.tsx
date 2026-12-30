"use client";

import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import styles from "./payments.module.css";
import { webhookReasons } from "../../../lib/fiat-ui";

type Status = "pending" | "confirmed" | "rejected";
type RecordItem = { id: string; campaignId: string; amountVnd: string; status: Status; transferContent: string; createdAt: string; confirmedAt: string | null };
type WebhookEvent = { providerId: number; amountVnd: string; donationId: string | null; outcome: 'review' | 'confirmed' | 'ignored'; reason: string; createdAt: string };
const date = (value: string) => new Date(value).toLocaleString("vi-VN");
const amount = (value: string) => `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
const statusLabel = (status: Status) => status === "confirmed" ? "Đã xác nhận mô phỏng" : status === "rejected" ? "Đã từ chối" : "Chờ đối soát";

export default function AdminPaymentsPage() {
  const [key, setKey] = useState("");
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [eventFilter, setEventFilter] = useState('review');
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState("");
  const [bankReference, setBankReference] = useState("");
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<"confirmed" | "rejected">("confirmed");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [createdCampaign, setCreatedCampaign] = useState<{id: string; name: string} | null>(null);
  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!key || loading) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setLoading(true); setError(""); setMessage(""); setCreatedCampaign(null);
    try {
      const result = await fetch("/api/fiat/admin/campaigns", {
        method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await result.json();
      if (!result.ok) throw new Error(body.error ?? 'Không tạo được đợt Test.');
      setCreatedCampaign(body.campaign);
      setMessage('Đã tạo đợt quyên góp Test.');
      form.reset();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không tạo được đợt Test.'); }
    finally { setLoading(false); }
  }

  async function simulateTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!key || loading) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setLoading(true); setError(""); setMessage("");
    try {
      const result = await fetch("/api/fiat/admin/campaign-transfers", {
        method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await result.json();
      if (!result.ok) throw new Error(body.error ?? 'Không đối soát được giao dịch Test.');
      setRecords(prev => prev.map(record => record.id === body.donation.id ? body.donation : record));
      setMessage('Đã khớp tài khoản, số tiền và mã nội dung. Yêu cầu chuyển sang Đã xác nhận mô phỏng.');
      form.reset();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không đối soát được giao dịch Test.'); }
    finally { setLoading(false); }
  }

  const loadRecords = useCallback(async (secret = key) => {
    setLoading(true); setError(""); setMessage("");
    setSelected('');
    try {
      const [response, eventResponse] = await Promise.all([
        fetch("/api/fiat/admin/donations", { headers: { authorization: `Bearer ${secret}` }, cache: "no-store" }),
        fetch("/api/fiat/admin/webhook-events", { headers: { authorization: `Bearer ${secret}` }, cache: "no-store" }),
      ]);
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không tải được danh sách donation.");
      if (!eventResponse.ok) throw new Error('Không tải được nhật ký webhook. Kiểm tra khóa quản trị và kết nối.');
      const eventBody = await eventResponse.json();
      setEvents(eventBody.events); setLoaded(true);
      setRecords(body.donations); setMessage(`${body.donations.length} yêu cầu đã tải.`);
    } catch (reason) { setRecords([]); setEvents([]); setLoaded(false); setError(reason instanceof Error ? reason.message : "Không thể tải dữ liệu."); }
    finally { setLoading(false); }
  }, [key]);

  async function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setLoading(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/fiat/admin/donations/${encodeURIComponent(selected)}/reconcile`, {
        method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ decision, bankReference: bankReference.trim(), note: note.trim() }),
      });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không thể ghi nhận kết quả đối soát.");
      const successMessage = decision === "confirmed" ? "Đã ghi nhận xác nhận mô phỏng." : "Đã ghi nhận từ chối mô phỏng.";
      setSelected(""); setBankReference(""); setNote(""); await loadRecords(); setMessage(successMessage);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể đối soát yêu cầu."); setLoading(false); }
  }

  const selectedRecord = records.find((record) => record.id === selected);
  return <main className={styles.page}>
    <header className={styles.header}><div><Link href="/donate" className={styles.back}>← Trang donation demo</Link><p className={styles.kicker}>CỨU TRỢ THIÊN TAI · MOCK ONLY</p><h1>Đối soát donation</h1><p>Dành cho quản trị viên. Theo dõi webhook SePay Test mode và đối soát thủ công; không nhận tiền thật.</p></div>
      <span className={styles.mode}>FIAT DEMO LEDGER</span></header>

    <aside className={styles.notice}><strong>Đối soát trong môi trường thử nghiệm</strong><p>Webhook hợp lệ được tự động đối chiếu. Khoản sai mã hoặc số tiền được giữ để rà soát, không tự xác nhận. Nhật ký bên dưới chỉ để đọc; quyết định thủ công không giải quyết hay gửi lại webhook cũ. Đây không phải tiền thật hoặc giao dịch multisig.</p></aside>

    <section className={styles.keyPanel}><div><h2>Khóa quản trị</h2><p>Khóa chỉ được giữ trong bộ nhớ trang hiện tại; không lưu vào URL hoặc localStorage. Máy chủ không cấu hình <code>FIAT_ADMIN_KEY</code> sẽ từ chối truy cập.</p></div>
      <form onSubmit={(event) => { event.preventDefault(); void loadRecords(key); }}><label htmlFor="admin-key">FIAT_ADMIN_KEY</label><input id="admin-key" type="password" value={key} disabled={loading} onChange={(event) => { setKey(event.target.value); setRecords([]); setEvents([]); setLoaded(false); setSelected(''); }} autoComplete="off" required /><div className={styles.keyActions}><button disabled={loading || !key}>{loading ? "Đang tải…" : "Tải danh sách"}</button><button type="button" className={styles.secondary} disabled={loading || !key} onClick={() => { setKey(""); setRecords([]); setEvents([]); setLoaded(false); setSelected(""); setBankReference(""); setNote(""); setError(""); setMessage(""); }}>Khóa lại</button></div></form>
    </section>

    <section className={styles.keyPanel} aria-label="Tạo đợt quyên góp Test">
      <div><h2>Tạo đợt quyên góp Test</h2><p>Chỉ quản trị cục bộ được tạo đợt. Dùng thông tin mẫu và tài khoản dạng TEST-123456; không dùng STK thật.</p>
      {createdCampaign && <p><Link href={`/donate?campaign=${encodeURIComponent(createdCampaign.id)}`}>Mở đợt: {createdCampaign.name} →</Link></p>}</div>
      <form onSubmit={event => void createCampaign(event)}>
        <label htmlFor="test-campaign-name">Tên đợt</label><input id="test-campaign-name" name="name" minLength={3} maxLength={80} required />
        <label htmlFor="test-bank">Ngân hàng mô phỏng</label><select id="test-bank" name="bank" className={styles.testBank}>{['BIDV', 'Vietcombank', 'VietinBank', 'Agribank', 'MB', 'ACB', 'Techcombank'].map(bank => <option key={bank}>{bank}</option>)}</select>
        <label htmlFor="test-holder">Tên chủ tài khoản mẫu</label><input id="test-holder" name="holder" minLength={3} maxLength={80} required />
        <label htmlFor="test-account">Số tài khoản Test</label><input id="test-account" name="testAccount" pattern="TEST-[0-9]{6,16}" placeholder="TEST-123456" autoComplete="off" required />
        <div className={styles.keyActions}><button disabled={!key || loading}>Tạo đợt Test</button></div>
      </form>
    </section>
    <section className={styles.keyPanel} aria-label="Mô phỏng ngân hàng báo có">
      <div><h2>Mô phỏng ngân hàng báo có</h2><p>Dành cho đợt Test tự tạo. Nhập mã nội dung demo của yêu cầu; hệ thống chỉ xác nhận khi khớp cả ngân hàng, tài khoản Test và số tiền. Không kết nối ngân hàng.</p></div>
      <form onSubmit={event => void simulateTransfer(event)}>
        <label htmlFor="transfer-bank">Ngân hàng nhận Test</label><select id="transfer-bank" name="bank" className={styles.testBank}>{['BIDV', 'Vietcombank', 'VietinBank', 'Agribank', 'MB', 'ACB', 'Techcombank'].map(bank => <option key={bank}>{bank}</option>)}</select>
        <label htmlFor="transfer-account">Tài khoản báo có Test</label><input id="transfer-account" name="testAccount" pattern="TEST-[0-9]{6,16}" placeholder="TEST-123456" autoComplete="off" required />
        <label htmlFor="transfer-amount">Số tiền báo có (VND)</label><input id="transfer-amount" name="amountVnd" type="number" min={1} max={1000000000} step={1} required />
        <label htmlFor="transfer-code">Mã nội dung demo</label><input id="transfer-code" name="transferContent" pattern="DEMO-[A-F0-9]{24}" autoComplete="off" required />
        <div className={styles.keyActions}><button disabled={!key || loading}>Gửi báo có mô phỏng</button></div>
      </form>
    </section>
    {error && <p className={styles.error} role="alert">{error}</p>}{message && <p className={styles.message} role="status">{message}</p>}
    <section className={styles.ledger} aria-label="Nhật ký webhook SePay">
      <div className={styles.sectionHeading}><div><p className={styles.kicker}>SEPAY TEST MODE · CHỈ ĐỌC</p><h2>Giao dịch cần rà soát</h2></div>
        <button className={styles.secondary} disabled={loading || !key} onClick={() => void loadRecords()}>Làm mới nhật ký</button></div>
      <p>Hiển thị tối đa 200 sự kiện gần nhất, không phải toàn bộ lịch sử. “Đã tiếp nhận webhook” không đồng nghĩa “đã xác nhận quyên góp”.</p>
      <label htmlFor="event-filter">Lọc kết quả </label><select id="event-filter" value={eventFilter} onChange={event => setEventFilter(event.target.value)}><option value="review">Cần rà soát</option><option value="confirmed">Đã tự động xác nhận</option><option value="ignored">Đã bỏ qua</option><option value="all">Tất cả</option></select>
      {!loaded ? <p className={styles.empty}>Nhập khóa quản trị và tải danh sách để xem nhật ký.</p> : !events.some(event => eventFilter === 'all' || event.outcome === eventFilter) ? <p className={styles.empty}>Không có sự kiện phù hợp trong 200 sự kiện gần nhất.</p> : <div className={styles.rows}>{events.filter(event => eventFilter === 'all' || event.outcome === eventFilter).map(event => <article className={styles.row} key={event.providerId}>
        <div className={styles.rowTop}><strong>SePay #{event.providerId}</strong><strong>{amount(event.amountVnd)}</strong></div>
        <p>{event.outcome === 'review' ? 'Cần rà soát' : event.outcome === 'confirmed' ? 'Đã tự động xác nhận' : 'Đã bỏ qua'} · {webhookReasons[event.reason] ?? 'Cần kiểm tra nhật ký hệ thống'}</p>
        <p>Yêu cầu: {event.donationId ?? 'Chưa tìm thấy yêu cầu tương ứng'}</p><p>Tiếp nhận: {date(event.createdAt)}</p>
      </article>)}</div>}
    </section>
    <section className={styles.ledger}><div className={styles.sectionHeading}><div><p className={styles.kicker}>LEDGER MÔ PHỎNG · RIÊNG KHỎI BLOCKCHAIN</p><h2>Yêu cầu donation</h2></div>
      <button className={styles.secondary} disabled={loading || !key} onClick={() => void loadRecords()}>Làm mới</button></div>
      {!records.length ? <p className={styles.empty}>Nhập khóa quản trị để tải các yêu cầu cần đối soát.</p> : <div className={styles.rows}>{records.map((record) => <article className={styles.row} key={record.id}>
        <div className={styles.rowTop}><div><span className={styles.id}>#{record.id}</span><span className={`${styles.badge} ${styles[record.status]}`}>{statusLabel(record.status)}</span></div><strong>{amount(record.amountVnd)}</strong></div>
        <div className={styles.details}><p><span>Campaign</span><strong>{record.campaignId}</strong></p><p><span>Nội dung chuyển khoản demo</span><code>{record.transferContent}</code></p><p><span>Tạo lúc</span><strong>{date(record.createdAt)}</strong></p>{record.confirmedAt && <p><span>Ghi nhận lúc</span><strong>{date(record.confirmedAt)}</strong></p>}</div>
        {record.status === "pending" ? <button className={styles.select} disabled={loading} onClick={() => { setSelected(record.id); setDecision("confirmed"); setBankReference(""); setNote(""); }}>Đối soát yêu cầu này</button> : <p className={styles.terminal}>Trạng thái cuối · không thể sửa</p>}
      </article>)}</div>}
    </section>

    {selectedRecord && <section className={styles.reconcile}><div><p className={styles.kicker}>GHI NHẬN QUYẾT ĐỊNH</p><h2>Donation #{selectedRecord.id}</h2><p>{amount(selectedRecord.amountVnd)} · {selectedRecord.transferContent}</p></div>
      <form onSubmit={(event) => void reconcile(event)}><label htmlFor="decision">Kết quả kiểm tra thủ công</label><select id="decision" value={decision} onChange={(event) => setDecision(event.target.value as "confirmed" | "rejected")}><option value="confirmed">Xác nhận mô phỏng</option><option value="rejected">Từ chối</option></select>
        <label htmlFor="bank-ref">Mã tham chiếu bản ghi demo</label><input id="bank-ref" value={bankReference} onChange={(event) => setBankReference(event.target.value)} placeholder="DEMO-..." maxLength={128} pattern={decision === "confirmed" ? "DEMO-.+" : undefined} required={decision === "confirmed"} />
        <label htmlFor="note">Ghi chú đối soát (không nhập thông tin cá nhân)</label><textarea id="note" value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={300} placeholder="Ví dụ: khớp số tiền và nội dung trong bản ghi thử" />
        <div className={styles.formActions}><button className={styles.confirm} disabled={loading || !key || (decision === "confirmed" && !bankReference.trim().startsWith("DEMO-"))}>{loading ? "Đang ghi nhận…" : decision === "confirmed" ? "Xác nhận mô phỏng" : "Ghi nhận từ chối"}</button><button type="button" className={styles.cancel} disabled={loading} onClick={() => setSelected("")}>Hủy</button></div>
        <p className={styles.helper}>Mã tham chiếu khi xác nhận phải bắt đầu bằng <code>DEMO-</code> và duy nhất. Hành động sẽ kết thúc trạng thái pending; vui lòng kiểm tra kỹ trước khi ghi nhận.</p>
      </form></section>}
    <footer className={styles.footer}>Không có thanh toán thật, không có tích hợp MoMo, và không ghi giao dịch rVND lên blockchain.</footer>
  </main>;
}
