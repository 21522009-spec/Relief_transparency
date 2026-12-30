'use client';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import styles from './portal.module.css';
import { HashCheck } from '../disbursements/hash-check';

type Member = { userId: string; username: string; name: string; status: string };
type Outflow = { key: string; source: 'bank' | 'statement'; eventId: string | null; description: string | null; importedAt: string | null; dateOnly: boolean; amountVnd: number | null; at: string | null; kind: string | null; status: string | null; reason: string | null; proposalId: string | null; note: string | null; classifiedAt: string | null;
  corrections: { at: string | null; from: string; to: string; reason: string; oldNote: string }[]; correctionsLeft: number };
type Figures = { incomeVnd: number; committedVnd: number; reportedVnd: number; spentVnd: number; unexplainedVnd: number; availableVnd: number; outflows: Outflow[]; statements: Statement[] };
type Statement = { id: string; sha256: string; periodFrom: string | null; periodTo: string | null; newLines: number; accountMatch: boolean | null; importedAt: string | null };
type MyFund = Figures & { fundId: string; name: string; accountLastFour: string | null; incomeKnown: boolean; ready: boolean; members: Member[] };
type Voucher = { id: string; label: string; type: string; size: number; sha256: string; uploadedAt: string | null; withdrawnAt: string | null };
type Vote = { name: string; decision: string; note: string | null; at: string | null };
type Proposal = { id: string; fundId: string; fundName: string; role: string; proposer: string; status: string; statusText: string; version: number; contentHash: string;
  recipientName: string; recipientBank: string; recipientAccount: string; purpose: string; amountVnd: string; deadline: string; approvals: number; rejections: number;
  votes: Vote[]; myVote: string | null; canVote: boolean; canEdit: boolean; canCancel: boolean; canReport: boolean; canAddVoucher: boolean; outflow: { amountVnd: string | null; at: string | null; dateOnly: boolean; source: 'bank' | 'statement'; reason: string | null; checkedAt: string | null; status: string } | null; vouchers: Voucher[]; createdAt: string | null; approvedAt: string | null;
  reportedAt: string | null; transferDate: string | null; reportNote: string | null; history: { at: string | null; who: string; what: string; version: number | null }[] };
type Data = { enabled: false } | { enabled: true; groupSize: number; quorum: number; myFunds: MyFund[]; invitations: { fundId: string; fundName: string; ownerName: string }[];
  approverOf: (Figures & { fundId: string; fundName: string; ownerName: string })[]; proposals: Proposal[] };

const money = (v: number | string) => new Intl.NumberFormat('vi-VN').format(Number(v)) + ' ₫';
const time = (v: string | null) => v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';
const day = (v: string) => v.split('-').reverse().join('/');
const when = (v: string | null, dateOnly: boolean) => !v ? '—' : dateOnly ? 'ngày ' + new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : time(v);
const SOURCE_TEXT = { bank: 'báo nợ ngân hàng qua SePay', statement: 'sao kê chủ quỹ nộp' };
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const row = { display: 'flex', gap: 10, flexWrap: 'wrap' as const, alignItems: 'center' };
const ok = { background: '#1d3a30', padding: 12, borderRadius: 10 };
const STATUS_COLOR: Record<string, string> = { pending: '#33264f', approved: '#1d3a30', reported: '#1d3a30', rejected: '#4a1f2a', cancelled: '#2a3142', expired: '#2a3142', reconciled: '#1d3a30', needs_explanation: '#5a3a12' };

async function send(op: string, body: Record<string, unknown>) {
  const response = await fetch('/api/owners/disbursement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...body }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Chưa lưu được. Kiểm tra kết nối rồi thử lại.');
  return result;
}
function Pending() {
  return <section className={styles.card} id="giai-ngan"><h2>Đề nghị chi và phê duyệt</h2>
    <p><strong>Đang chờ.</strong> Chưa có nhóm 5 người có quyền duyệt, nên chưa thể lập đề nghị chi trên website. Khi có, mỗi khoản chi cần ít nhất 3 người khác nhau duyệt cùng nội dung trước khi chủ tài khoản tự chuyển bằng app ngân hàng.</p>
    <a href="/disbursements" style={{ color: '#c7b8ff' }}>Xem quy trình giải ngân</a>
  </section>;
}
function Action({ label, run, done, success, children, secondary, disabled }: { label: string; run: () => Promise<unknown>; done: (m: string) => void; success: string; children?: ReactNode; secondary?: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form onSubmit={async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await run(); done(success); } catch (x) { setError(x instanceof Error ? x.message : 'Có lỗi.'); } finally { setBusy(false); } }}>
    {children}
    {error && <p role="alert" style={{ color: '#ffb3c1', margin: 0 }}>{error}</p>}
    <div style={row}><button className={secondary ? styles.secondary : undefined} style={secondary ? { marginTop: 0 } : undefined} disabled={busy || disabled}>{busy ? 'Đang lưu…' : label}</button></div>
  </form>;
}
function ProposalForm({ fund, initial, onDone, onCancel }: { fund: { fundId: string; name: string; availableVnd: number }; initial?: Proposal; onDone: (m: string) => void; onCancel?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = event.currentTarget;
    try {
      const body = Object.fromEntries(new FormData(form));
      await send(initial ? 'edit' : 'create', initial ? { ...body, id: initial.id } : { ...body, fundId: fund.fundId });
      form.reset();
      onDone(initial ? 'Đã lưu nội dung mới. Các lượt duyệt trước không còn hiệu lực, người duyệt cần duyệt lại.' : 'Đã gửi đề nghị chi. Nhóm duyệt sẽ thấy đề nghị này khi đăng nhập.');
    } catch (x) { setError(x instanceof Error ? x.message : 'Có lỗi.'); } finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    {initial && <p style={{ margin: 0, fontWeight: 700 }}>Sửa nội dung sẽ tạo phiên bản mới. {initial.approvals > 0 ? `${initial.approvals} lượt duyệt hiện có sẽ mất hiệu lực.` : ''}</p>}
    <label>Người hoặc đơn vị nhận (hiện công khai)<input name="recipientName" required minLength={2} maxLength={120} defaultValue={initial?.recipientName} placeholder="Ví dụ: Trạm y tế xã A" /><small>Không ghi số CCCD, số điện thoại hay địa chỉ nhà.</small></label>
    <label>Ngân hàng nhận<input name="recipientBank" required minLength={2} maxLength={60} defaultValue={initial?.recipientBank} placeholder="Ví dụ: Vietcombank" /></label>
    <label>Số tài khoản nhận<input name="recipientAccount" required inputMode="numeric" pattern="[0-9 .\-]{6,30}" defaultValue={initial?.recipientAccount} /><small>Chỉ nhóm duyệt thấy đầy đủ. Trang công khai chỉ hiện 4 số cuối.</small></label>
    <label>Mục đích chi<textarea name="purpose" required minLength={10} maxLength={1000} rows={3} defaultValue={initial?.purpose} placeholder="Ví dụ: Mua 200 thùng nước uống cho điểm sơ tán" /></label>
    <label>Số tiền (VND)<input name="amountVnd" required inputMode="numeric" pattern="[0-9 .,]{1,15}" defaultValue={initial?.amountVnd} /><small>Còn có thể đề nghị: {money(Math.max(0, fund.availableVnd + (initial ? Number(initial.amountVnd) : 0)))}.</small></label>
    <label>Thời hạn chi<input name="deadline" type="date" required min={today()} defaultValue={initial?.deadline} /><small>Quá hạn mà chưa báo chi thì đề nghị tự hết hiệu lực.</small></label>
    {error && <p role="alert" style={{ color: '#ffb3c1', margin: 0 }}>{error}</p>}
    <div style={row}><button disabled={busy}>{busy ? 'Đang gửi…' : initial ? 'Lưu nội dung mới' : 'Gửi đề nghị chi'}</button>
      {onCancel && <button type="button" className={styles.secondary} style={{ marginTop: 0 }} onClick={onCancel} disabled={busy}>Hủy</button>}</div>
  </form>;
}
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf' };
function VoucherUpload({ p, done }: { p: Proposal; done: (m: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState('Biên lai chuyển khoản');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!file) return;
    setBusy(true); setError('');
    try {
      const type = TYPES[file.name.split('.').pop()?.toLowerCase() || ''] || file.type;
      const response = await fetch('/api/owners/voucher', { method: 'POST', body: file, headers: { 'Content-Type': type, 'x-proposal-id': p.id,
        'x-voucher-label': encodeURIComponent(label), 'x-redaction-confirmed': confirmed ? 'yes' : 'no' } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Chưa tải lên được. Kiểm tra kết nối rồi thử lại.');
      done(`Đã đăng chứng từ. Mã SHA-256: ${result.sha256}.${result.metadataRemoved ? ' Thông tin ẩn trong ảnh (như vị trí GPS, loại máy chụp) đã được bỏ.' : ''}`);
    } catch (x) { setError(x instanceof Error ? x.message : 'Có lỗi.'); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} style={{ marginTop: 12 }}>
    <p style={{ margin: 0, fontWeight: 700 }}>Đăng chứng từ chi (hiện công khai)</p>
    <p style={{ margin: 0 }}>Trước khi đăng, hãy che bằng công cụ vẽ hoặc cắt ảnh: số tài khoản đầy đủ, số CCCD, số điện thoại, địa chỉ nhà và chữ ký. Ảnh chụp màn hình biên lai trong app ngân hàng là dễ nhất.</p>
    <label>Tên chứng từ<input value={label} onChange={e => setLabel(e.target.value)} minLength={3} maxLength={120} required /></label>
    <label>Chọn file (ảnh PNG, JPG hoặc PDF, tối đa 2 MB)<input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" required onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
      <span>Tôi đã kiểm tra và che hết thông tin riêng tư trong file này.</span></label>
    {error && <p role="alert" style={{ color: '#ffb3c1', margin: 0 }}>{error}</p>}
    <div style={row}><button disabled={busy || !file || !confirmed}>{busy ? 'Đang tải lên…' : 'Đăng chứng từ'}</button></div>
  </form>;
}
function VoucherList({ p, reload }: { p: Proposal; reload: (m: string) => void }) {
  const [withdrawing, setWithdrawing] = useState('');
  const [reason, setReason] = useState('');
  if (!p.vouchers.length) return null;
  return <div style={{ marginTop: 10 }}><strong>Chứng từ đã đăng</strong>
    {p.vouchers.map(v => <div key={v.id} style={{ borderLeft: '3px solid #70608f', padding: '6px 12px', margin: '6px 0' }}>
      {v.withdrawnAt ? <p style={{ margin: 0 }}>{v.label} · đã gỡ lúc {time(v.withdrawnAt)}</p> : <>
        <p style={{ margin: 0 }}><a href={`/api/disbursements/vouchers/${v.id}`} target="_blank" rel="noopener" style={{ color: '#c7b8ff' }}>{v.label}</a> · {time(v.uploadedAt)}</p>
        <p style={{ margin: 0 }}><small>SHA-256: <code style={{ overflowWrap: 'anywhere' }}>{v.sha256}</code></small></p>
        {p.canAddVoucher && (withdrawing === v.id
          ? <Action label="Gỡ khỏi trang công khai" success="Đã gỡ chứng từ. Lịch sử vẫn ghi lại việc gỡ." secondary done={m => { setWithdrawing(''); setReason(''); reload(m); }}
              run={() => send('withdraw-voucher', { voucherId: v.id, reason })} disabled={reason.trim().length < 5}>
              <label>Lý do gỡ (chỉ bạn và nhóm duyệt thấy)<input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder="Ví dụ: quên che số điện thoại" /></label>
            </Action>
          : <button className={styles.secondary} style={{ marginTop: 6, padding: '6px 12px' }} onClick={() => setWithdrawing(v.id)}>Gỡ chứng từ này</button>)}
      </>}
    </div>)}
  </div>;
}
function ProposalCard({ p, fund, reload }: { p: Proposal; fund?: MyFund; reload: (m: string) => void }) {
  const [open, setOpen] = useState<'' | 'approve' | 'reject' | 'edit' | 'cancel' | 'report'>('');
  const [note, setNote] = useState('');
  const close = (m: string) => { setOpen(''); setNote(''); reload(m); };
  return <article className={styles.fund}>
    <div style={row}><span className={styles.badge} style={{ background: STATUS_COLOR[p.status] }}>{p.statusText}</span>
      {p.status === 'pending' && <span className={styles.badge}>Đã duyệt {p.approvals}/3{p.rejections ? ` · ${p.rejections} từ chối` : ''}</span>}
      <small>{p.fundName} · phiên bản {p.version}</small></div>
    <h3 style={{ fontSize: 26, margin: '10px 0 4px' }}>{money(p.amountVnd)}</h3>
    <p style={{ margin: 0 }}>Cho <strong>{p.recipientName}</strong> · {p.recipientBank} · số tài khoản <strong>{p.recipientAccount}</strong></p>
    <p style={{ margin: '6px 0' }}>{p.purpose}</p>
    <p style={{ margin: 0 }}><small>Thời hạn {day(p.deadline)} · lập bởi {p.proposer} lúc {time(p.createdAt)}</small></p>
    {p.outflow && <p style={{ ...ok, background: p.outflow.reason ? '#3d2a10' : '#1d3a30' }}>{p.outflow.reason
      ? <>Cần giải trình: {p.outflow.reason}. </>
      : <>Đã đối soát: tiền ra {money(p.outflow.amountVnd!)} {p.outflow.dateOnly ? '' : 'lúc '}{when(p.outflow.at, p.outflow.dateOnly)}, khớp số được duyệt. </>}
      <small>Nguồn: {SOURCE_TEXT[p.outflow.source]} · phân loại lúc {time(p.outflow.checkedAt)}</small></p>}
    {p.status === 'reported' && <p style={ok}>Chủ tài khoản báo đã chuyển ngày {day(p.transferDate!)}{p.reportNote ? ` · ${p.reportNote}` : ''}. Đây là lời khai của người chuyển, chưa được ngân hàng xác nhận độc lập.</p>}
    {p.votes.length > 0 && <ul style={{ margin: '8px 0', paddingLeft: 20 }}>{p.votes.map((v, i) => <li key={i}>{v.name}: {v.decision === 'approve' ? 'Duyệt' : 'Từ chối'}{v.note ? ` · “${v.note}”` : ''} <small>({time(v.at)})</small></li>)}</ul>}
    <VoucherList p={p} reload={reload} />
    {p.canAddVoucher && open === '' && <VoucherUpload p={p} done={reload} />}
    {p.myVote && <p style={{ margin: 0 }}><small>Bạn đã {p.myVote === 'approve' ? 'duyệt' : 'từ chối'} nội dung này.</small></p>}

    {open === 'approve' || open === 'reject' ? <Action label={open === 'approve' ? 'Xác nhận duyệt' : 'Xác nhận từ chối'} done={close} success={open === 'approve' ? 'Đã ghi phiếu duyệt của bạn.' : 'Đã ghi phiếu từ chối của bạn.'} disabled={open === 'reject' && note.trim().length < 5}
        run={() => send('vote', { id: p.id, version: p.version, contentHash: p.contentHash, decision: open, note })}>
        <p style={{ margin: 0, fontWeight: 700 }}>{open === 'approve' ? `Bạn đồng ý chi ${money(p.amountVnd)} cho ${p.recipientName}, tài khoản ${p.recipientAccount} tại ${p.recipientBank}? Không thể đổi phiếu.` : 'Từ chối đề nghị này? Không thể đổi phiếu.'}</p>
        <label>{open === 'reject' ? 'Lý do (bắt buộc)' : 'Ghi chú (không bắt buộc)'}<textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={300} required={open === 'reject'} /></label>
        <small>Ghi chú chỉ chủ quỹ và nhóm duyệt thấy.</small>
        <button type="button" className={styles.secondary} style={{ marginTop: 0, justifySelf: 'start' }} onClick={() => setOpen('')}>Quay lại</button>
      </Action>
    : open === 'edit' && fund ? <ProposalForm fund={fund} initial={p} onDone={close} onCancel={() => setOpen('')} />
    : open === 'cancel' ? <Action label="Xác nhận hủy" done={close} success="Đã hủy đề nghị." run={() => send('cancel', { id: p.id })}>
        <p style={{ margin: 0, fontWeight: 700 }}>Hủy đề nghị này? Không thể mở lại. Muốn chi lại thì lập đề nghị mới.</p>
        <button type="button" className={styles.secondary} style={{ marginTop: 0, justifySelf: 'start' }} onClick={() => setOpen('')}>Quay lại</button>
      </Action>
    : open === 'report' ? <Action label="Lưu báo đã chuyển" done={close} success="Đã lưu. Trang công khai ghi “Người chuyển đã báo chi”." run={async () => {
          const form = document.getElementById(`report-${p.id}`) as HTMLFieldSetElement;
          const get = (n: string) => (form.querySelector(`[name=${n}]`) as HTMLInputElement).value;
          return send('report', { id: p.id, transferRef: get('transferRef'), transferDate: get('transferDate'), note: get('note') });
        }}>
        <fieldset id={`report-${p.id}`} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 14 }}>
          <p style={{ margin: 0, fontWeight: 700 }}>Chỉ bấm sau khi bạn đã tự chuyển {money(p.amountVnd)} bằng app ngân hàng. Website không chuyển tiền.</p>
          <label>Mã giao dịch trong biên lai ngân hàng<input name="transferRef" required minLength={4} maxLength={64} /><small>Chỉ dùng để chống ghi trùng, không hiện công khai.</small></label>
          <label>Ngày chuyển<input name="transferDate" type="date" required max={today()} defaultValue={today()} /></label>
          <label>Ghi chú (không bắt buộc)<input name="note" maxLength={300} /></label>
        </fieldset>
        <button type="button" className={styles.secondary} style={{ marginTop: 0, justifySelf: 'start' }} onClick={() => setOpen('')}>Quay lại</button>
      </Action>
    : <div style={{ ...row, marginTop: 12 }}>
        {p.canVote && <><button onClick={() => setOpen('approve')}>Duyệt</button><button className={styles.secondary} style={{ marginTop: 0 }} onClick={() => setOpen('reject')}>Từ chối</button></>}
        {p.canReport && <button onClick={() => setOpen('report')}>Tôi đã chuyển tiền</button>}
        {p.canEdit && fund && <button className={styles.secondary} style={{ marginTop: 0 }} onClick={() => setOpen('edit')}>Sửa nội dung</button>}
        {p.canCancel && <button className={styles.secondary} style={{ marginTop: 0 }} onClick={() => setOpen('cancel')}>Hủy đề nghị</button>}
      </div>}
    <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer', minHeight: 44 }}>Lịch sử ({p.history.length})</summary>
      <ul style={{ paddingLeft: 20 }}>{p.history.map((h, i) => <li key={i}><small>{time(h.at)} · {h.who}: {h.what}{h.version ? ` (phiên bản ${h.version})` : ''}</small></li>)}</ul>
    </details>
  </article>;
}
const KIND_TEXT: Record<string, string> = { proposal: 'Khớp với một đề nghị chi', unexplained: 'Tiền của quỹ nhưng chưa có đề nghị chi', 'not-fund': 'Không thuộc quỹ' };
function Figures({ f }: { f: Figures }) {
  return <p style={{ margin: 0 }}>Đã nhận {money(f.incomeVnd)} · Đang chờ hoặc đã duyệt {money(f.committedVnd)} · Đã báo chi, chờ đối chiếu ngân hàng {money(f.reportedVnd)} · Đã chi theo báo nợ {money(f.spentVnd)}{f.unexplainedVnd ? <> (trong đó <strong>cần giải trình {money(f.unexplainedVnd)}</strong>)</> : null} · <strong>Còn có thể đề nghị {money(Math.max(0, f.availableVnd))}</strong></p>;
}
function Classify({ o, fundId, proposals, done, cancel, fix = false }: { o: Outflow; fundId: string; proposals: Proposal[]; done: (m: string) => void; cancel: () => void; fix?: boolean }) {
  const candidates = proposals.filter(p => p.fundId === fundId && p.status === 'reported' && p.id !== o.proposalId)
    .sort((a, b) => Number(Number(b.amountVnd) === o.amountVnd) - Number(Number(a.amountVnd) === o.amountVnd));
  const [kind, setKind] = useState(candidates.length ? 'proposal' : fix && o.kind === 'unexplained' ? 'not-fund' : 'unexplained');
  const [proposalId, setProposalId] = useState(candidates[0]?.id ?? '');
  const [note, setNote] = useState('');
  const chosen = candidates.find(p => p.id === proposalId);
  const warn = kind === 'proposal' && chosen && Number(chosen.amountVnd) !== o.amountVnd;
  const same = fix && kind === o.kind && kind !== 'proposal';
  return <Action label={fix ? 'Lưu đính chính' : 'Lưu phân loại'} success={fix ? 'Đã đính chính. Phân loại cũ vẫn được giữ trong lịch sử.' : 'Đã lưu phân loại khoản tiền ra.'} done={done}
      disabled={note.trim().length < (fix ? 10 : 5) || (kind === 'proposal' && !chosen) || same}
      run={() => fix ? send('correct-outflow', { fundId, key: o.key, kind, proposalId: kind === 'proposal' ? proposalId : undefined, reason: note })
        : send('classify-outflow', { fundId, key: o.key, kind, proposalId: kind === 'proposal' ? proposalId : undefined, note })}>
    {fix && <p style={{ margin: 0 }}>Hiện tại: <strong>{o.status === 'reconciled' ? 'Đã đối soát' : o.status === 'not-fund' ? 'Không thuộc quỹ' : 'Cần giải trình'}</strong>{o.reason ? ` (${o.reason})` : ''}. Chọn phân loại đúng bên dưới.</p>}
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 10 }}><legend style={{ fontWeight: 700, marginBottom: 6 }}>{fix ? 'Phân loại đúng là gì?' : 'Khoản tiền ra này là gì?'}</legend>
      {(['proposal', 'unexplained', 'not-fund'] as const).map(k => <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
        <input type="radio" name={`kind-${o.key}`} checked={kind === k} onChange={() => setKind(k)} disabled={k === 'proposal' && !candidates.length} />
        <span>{KIND_TEXT[k]}{k === 'proposal' && !candidates.length ? ' (chưa có đề nghị nào đã báo chi)' : ''}{k === 'not-fund' ? ': ví dụ chi tiêu cá nhân trên cùng tài khoản. Trang công khai chỉ hiện số khoản, không hiện số tiền; nhóm duyệt vẫn thấy đầy đủ.' : ''}{k === 'unexplained' ? ': trang công khai sẽ ghi “Cần giải trình” và trừ khoản này vào tiền quỹ.' : ''}</span></label>)}
    </fieldset>
    {kind === 'proposal' && <label>Đề nghị chi tương ứng<select value={proposalId} onChange={e => setProposalId(e.target.value)}>
      {candidates.map(p => <option key={p.id} value={p.id}>{money(p.amountVnd)} · {p.recipientName} · báo chi ngày {p.transferDate ? day(p.transferDate) : '—'}</option>)}</select></label>}
    {warn && <p role="alert" style={{ margin: 0, color: '#ffd59a' }}>Số tiền ra khác số được duyệt. Đề nghị sẽ được ghi là “Cần giải trình”, không phải “Đã đối soát”.</p>}
    {same && <p role="alert" style={{ margin: 0, color: '#ffd59a' }}>Đây là phân loại hiện tại. Hãy chọn một phân loại khác.</p>}
    {fix ? <label>Lý do đính chính (bắt buộc, ít nhất 10 ký tự, <strong>hiện công khai</strong>)<textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={300} placeholder="Ví dụ: bấm nhầm đề nghị; khoản này là tiền mua nước, khớp biên lai FT…" /></label>
      : <label>Căn cứ phân loại (bắt buộc, chỉ bạn và nhóm duyệt thấy)<textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={300} placeholder="Ví dụ: khớp biên lai FT… trong app ngân hàng" /></label>}
    <p style={{ margin: 0, fontWeight: 700 }}>{fix ? `Phân loại cũ không bị xóa: trang công khai ghi rõ đã đính chính, từ gì sang gì và lý do. Khoản này còn đính chính được ${o.correctionsLeft} lần.` : 'Lưu xong, nếu sai bạn vẫn đính chính được, nhưng lần đính chính sẽ hiện công khai.'}</p>
    {fix && <p style={{ margin: 0 }}><small>Không ghi số tài khoản, số điện thoại hay tên người nhận cá nhân vào lý do.</small></p>}
    <button type="button" className={styles.secondary} style={{ marginTop: 0, justifySelf: 'start' }} onClick={cancel}>Quay lại</button>
  </Action>;
}
type Preview = { accountLastFour: string | null; accountMatch: boolean | null; periodFrom: string | null; periodTo: string | null; incomingCount: number; outCount: number;
  outTotalVnd: number; newCount: number; newTotalVnd: number; knownCount: number; fromBankCount: number; skippedCount: number; skipped: { line: number; reason: string }[];
  columns: Record<string, string>; alreadyImportedAt: string | null; newLines: { date: string; time: string | null; amountVnd: number; description: string }[] };
const COLUMN_TEXT: Record<string, string> = { date: 'Ngày', debit: 'Tiền ra', amount: 'Số tiền', credit: 'Tiền vào', ref: 'Số tham chiếu', description: 'Nội dung' };
function StatementUpload({ fund, done }: { fund: MyFund; done: (m: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmAccount, setConfirmAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function upload(chosen: File, commit: boolean) {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/owners/statement', { method: 'POST', body: chosen, headers: { 'Content-Type': 'application/octet-stream',
        'x-fund-id': encodeURIComponent(fund.fundId), 'x-statement-commit': commit ? 'yes' : 'no', 'x-account-confirmed': confirmAccount ? 'yes' : 'no' } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Chưa đọc được file. Kiểm tra kết nối rồi thử lại.');
      if (commit) { setFile(null); setPreview(null); done(`Đã nhập ${result.newCount} khoản tiền ra từ sao kê. Hãy phân loại từng khoản ở danh sách bên dưới.`); }
      else setPreview(result);
    } catch (x) { setError(x instanceof Error ? x.message : 'Có lỗi.'); } finally { setBusy(false); }
  }
  const p = preview, blocked = !p || !p.newCount || !!p.alreadyImportedAt || (p.accountMatch === false && !confirmAccount);
  return <div style={{ marginTop: 12 }}>
    <p style={{ margin: 0 }}>Dùng khi ngân hàng không báo tiền ra qua SePay. Trong app hoặc trang web ngân hàng, mở sao kê tài khoản nhận quỹ, chọn khoảng ngày rồi tải về dạng <strong>Excel (.xlsx)</strong> hoặc <strong>CSV</strong>. Không cần sửa file.</p>
    <label>Chọn file sao kê (tối đa 2 MB)<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
      onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); setPreview(null); setConfirmAccount(false); if (f) void upload(f, false); }} /></label>
    {busy && <p role="status" style={{ margin: 0 }}>Đang đọc file…</p>}
    {error && <p role="alert" style={{ color: '#ffb3c1', margin: 0 }}>{error}</p>}
    {p && <div style={{ borderLeft: '3px solid #70608f', padding: '8px 12px', marginTop: 10, display: 'grid', gap: 8 }}>
      {p.accountMatch === true && <p style={{ margin: 0 }}>Đúng sao kê của tài khoản nhận quỹ (đuôi {p.accountLastFour}).</p>}
      {p.accountMatch === false && <p role="alert" style={{ margin: 0, color: '#ffd59a' }}>Không thấy số tài khoản nhận quỹ (đuôi {p.accountLastFour}) trong file. Có thể bạn chọn nhầm sao kê của tài khoản khác.</p>}
      {p.accountMatch === null && <p style={{ margin: 0 }}>Quỹ chưa có tài khoản nhận tiền nên chưa đối chiếu được số tài khoản trong file.</p>}
      <p style={{ margin: 0 }}>{p.periodFrom ? <>Từ {day(p.periodFrom)} đến {day(p.periodTo!)}: </> : null}<strong>{p.outCount} khoản tiền ra</strong>, tổng {money(p.outTotalVnd)}. {p.incomingCount} khoản tiền vào được bỏ qua (tiền vào đã lấy từ ngân hàng).</p>
      <p style={{ margin: 0 }}><strong>Sẽ nhập {p.newCount} khoản mới, tổng {money(p.newTotalVnd)}.</strong>{p.knownCount ? ` ${p.knownCount} khoản đã nhập từ sao kê trước.` : ''}{p.fromBankCount ? ` ${p.fromBankCount} khoản đã có từ báo nợ ngân hàng.` : ''}</p>
      {p.skippedCount > 0 && <div><p style={{ margin: 0, color: '#ffd59a' }}>{p.skippedCount} dòng không đọc được, sẽ không nhập:</p>
        <ul style={{ margin: '4px 0', paddingLeft: 20 }}>{p.skipped.map(x => <li key={x.line}>Dòng {x.line}: {x.reason}</li>)}</ul></div>}
      {p.alreadyImportedAt && <p role="alert" style={{ margin: 0, color: '#ffd59a' }}>File này đã được nhập lúc {time(p.alreadyImportedAt)}.</p>}
      {p.newLines.length > 0 && <details><summary style={{ cursor: 'pointer', minHeight: 44 }}>Xem các khoản sẽ nhập</summary>
        <ul style={{ paddingLeft: 20 }}>{p.newLines.map((l, i) => <li key={i}>{day(l.date)}{l.time ? ` ${l.time}` : ''} · <strong>{money(l.amountVnd)}</strong>{l.description ? ` · ${l.description}` : ''}</li>)}</ul>
        {p.newCount > p.newLines.length && <p>… và {p.newCount - p.newLines.length} khoản nữa.</p>}</details>}
      <p style={{ margin: 0 }}><small>Hệ thống đọc các cột: {Object.entries(p.columns).map(([k, v]) => `${COLUMN_TEXT[k] ?? k} = “${v}”`).join(' · ')}. Nếu cột sai, đừng nhập và báo cho người quản trị.</small></p>
      {p.accountMatch === false && <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={confirmAccount} onChange={e => setConfirmAccount(e.target.checked)} />
        <span>Tôi chắc đây là sao kê của tài khoản nhận quỹ. Nhóm duyệt và trang công khai sẽ thấy cảnh báo “không thấy số tài khoản quỹ trong file”.</span></label>}
      <p style={{ margin: 0 }}><small>File gốc không được lưu. Hệ thống chỉ giữ các khoản tiền ra (ngày, số tiền, nội dung chỉ bạn thấy) và mã SHA-256 của file để nhóm duyệt kiểm tra. Đã nhập thì không xóa được.</small></p>
      <div style={row}><button disabled={busy || blocked} onClick={() => file && void upload(file, true)}>{busy ? 'Đang nhập…' : `Nhập ${p.newCount} khoản tiền ra`}</button></div>
    </div>}
  </div>;
}
function Statements({ list, owner }: { list: Statement[]; owner: boolean }) {
  if (!list.length) return null;
  return <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer', minHeight: 44 }}>Sao kê đã nhập ({list.length})</summary>
    {!owner && <p style={{ margin: '4px 0' }}><small>Để chắc chủ quỹ không bỏ bớt dòng, hãy xin file sao kê gốc rồi chọn file đó ở ô kiểm tra bên dưới: mã phải trùng.</small></p>}
    {list.map(x => <div key={x.id} style={{ borderLeft: '3px solid #70608f', padding: '6px 12px', margin: '6px 0' }}>
      <p style={{ margin: 0 }}>{x.periodFrom ? `${day(x.periodFrom)} – ${day(x.periodTo!)}` : 'Không rõ khoảng ngày'} · {x.newLines} khoản mới · nhập lúc {time(x.importedAt)}</p>
      {x.accountMatch === false && <p style={{ margin: 0, color: '#ffd59a' }}>Không thấy số tài khoản quỹ trong file này.</p>}
      <p style={{ margin: 0 }}><small>SHA-256: <code style={{ overflowWrap: 'anywhere' }}>{x.sha256}</code></small></p>
      {!owner && <HashCheck expected={x.sha256} label="sao kê" statement />}
    </div>)}
  </details>;
}
function Outflows({ f, fund, fundId, proposals, reload, canClassify }: { f: Figures; fund?: MyFund; fundId: string; proposals: Proposal[]; reload: (m: string) => void; canClassify: boolean }) {
  const [open, setOpen] = useState('');
  const todo = f.outflows.filter(o => !o.status), done = f.outflows.filter(o => o.status);
  const amount = (o: Outflow) => o.amountVnd == null ? 'Không rõ số tiền' : money(o.amountVnd);
  const origin = (o: Outflow) => o.source === 'bank' ? `báo nợ ngân hàng, mã SePay ${o.eventId}` : `sao kê nhập lúc ${time(o.importedAt)}`;
  return <div style={{ marginTop: 12 }}>
    <h3 style={{ margin: '0 0 6px' }}>Tiền ra của tài khoản quỹ{todo.length ? ` · ${todo.length} khoản chưa phân loại` : ''}</h3>
    <p style={{ margin: 0 }}><small>Lấy từ báo nợ ngân hàng qua SePay và từ sao kê chủ quỹ nhập. Khoản không có ở cả hai nguồn sẽ không hiện, nên danh sách này chưa chắc đầy đủ.</small></p>
    {canClassify && fund && <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer', minHeight: 44, fontWeight: 700 }}>Nhập sao kê ngân hàng</summary>
      <StatementUpload fund={fund} done={reload} /></details>}
    <Statements list={f.statements} owner={canClassify} />
    {f.outflows.length === 0 && <p>Chưa có khoản tiền ra nào.</p>}
    {todo.map(o => <div key={o.key} style={{ borderLeft: '3px solid #c79a3a', padding: '8px 12px', margin: '8px 0' }}>
      <p style={{ margin: 0 }}><strong>{amount(o)}</strong> · {when(o.at, o.dateOnly)}{o.description ? ` · ${o.description}` : ''}<br /><small>Nguồn: {origin(o)}</small></p>
      {canClassify && (open === o.key ? <Classify o={o} fundId={fundId} proposals={proposals} done={m => { setOpen(''); reload(m); }} cancel={() => setOpen('')} />
        : <button style={{ marginTop: 8 }} onClick={() => setOpen(o.key)}>Phân loại</button>)}
    </div>)}
    {done.length > 0 && <details><summary style={{ cursor: 'pointer', minHeight: 44 }}>Đã phân loại ({done.length})</summary>
      {done.map(o => <div key={o.key} style={{ margin: '8px 0' }}>
        <p style={{ margin: 0 }}>{amount(o)} · {when(o.at, o.dateOnly)}{o.description ? ` · ${o.description}` : ''} · <strong>{o.status === 'reconciled' ? 'Đã đối soát' : o.status === 'not-fund' ? 'Không thuộc quỹ' : 'Cần giải trình'}</strong>{o.reason ? ` (${o.reason})` : ''}<br /><small>Nguồn: {origin(o)} · {o.corrections.length ? 'Lý do đính chính' : 'Căn cứ'}: {o.note} · {time(o.classifiedAt)}</small></p>
        {o.corrections.length > 0 && <ul style={{ margin: '4px 0', paddingLeft: 20 }}>{o.corrections.map((c, i) => <li key={i}><small>Đính chính lúc {time(c.at)}: từ “{c.from}” sang “{c.to}”. Lý do: {c.reason}. Căn cứ cũ: {c.oldNote}</small></li>)}</ul>}
        {canClassify && (open === 'fix:' + o.key ? <Classify fix o={o} fundId={fundId} proposals={proposals} done={m => { setOpen(''); reload(m); }} cancel={() => setOpen('')} />
          : o.correctionsLeft > 0 ? <button className={styles.secondary} style={{ marginTop: 6, padding: '6px 12px' }} onClick={() => setOpen('fix:' + o.key)}>Đính chính</button>
          : <p style={{ margin: 0 }}><small>Đã hết số lần đính chính.</small></p>)}
      </div>)}
    </details>}
  </div>;
}
function Group({ fund, size, reload }: { fund: MyFund; size: number; reload: (m: string) => void }) {
  const active = fund.members.filter(m => m.status === 'active').length;
  const [username, setUsername] = useState('');
  return <div>
    <h3 style={{ margin: '0 0 6px' }}>Nhóm duyệt: {active}/{size} người đã nhận lời</h3>
    <p style={{ margin: 0 }}>Mỗi khoản chi cần 3 người trong nhóm duyệt cùng một nội dung. Bạn là chủ quỹ nên không nằm trong nhóm và không tự duyệt.</p>
    <ul style={{ paddingLeft: 20 }}>{fund.members.map(m => <li key={m.userId} style={{ marginBottom: 6 }}>{m.name} (@{m.username}) · {m.status === 'active' ? 'Đã nhận lời' : 'Chờ trả lời'}
      {m.status === 'invited' && <button className={styles.secondary} style={{ marginTop: 0, marginLeft: 10, padding: '6px 12px' }}
        onClick={() => void send('revoke', { fundId: fund.fundId, userId: m.userId }).then(() => reload('Đã thu hồi lời mời.'), e => reload(e.message))}>Thu hồi</button>}</li>)}</ul>
    {fund.members.length < size && <Action label="Gửi lời mời" success="Đã gửi lời mời. Người được mời cần đăng nhập và bấm Nhận lời." done={m => { setUsername(''); reload(m); }}
        run={() => send('invite', { fundId: fund.fundId, username })} disabled={username.trim().length < 3}>
      <label>Tên đăng nhập của người bạn muốn mời<input value={username} onChange={e => setUsername(e.target.value)} placeholder="Ví dụ: nguyenvana" maxLength={64} /><small>Người đó cần tự đăng ký tài khoản ở trang này trước.</small></label>
    </Action>}
    {fund.members.length >= size && active < size && <p><small>Đang chờ {size - active} người trả lời.</small></p>}
  </div>;
}
export function Disbursements() {
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState('');
  async function load(m = '') {
    try {
      const response = await fetch('/api/owners/disbursements', { cache: 'no-store' });
      setData(response.ok ? await response.json() : { enabled: false });
    } catch { setData({ enabled: false }); }
    setMessage(m);
  }
  useEffect(() => { void load(); }, []);
  if (!data) return <section className={styles.card} id="giai-ngan"><h2>Đề nghị chi và phê duyệt</h2><p role="status">Đang tải…</p></section>;
  if (!data.enabled) return <Pending />;
  const fundOf = new Map(data.myFunds.map(f => [f.fundId, f]));
  const toVote = data.proposals.filter(p => p.canVote);
  return <section className={styles.card} id="giai-ngan"><h2>Đề nghị chi và phê duyệt</h2>
    <aside className={styles.notice} style={{ marginTop: 0 }}><strong>Mô phỏng.</strong> Đây là bản thử bằng dữ liệu giả, chưa có tiền thật nào được chi qua website. Duyệt trên website là bản ghi quản lý: nó không khóa tài khoản ngân hàng và không tự chuyển tiền.</aside>
    {message && <p role="status" style={ok}>{message}</p>}

    {data.invitations.map(i => <article className={styles.fund} key={i.fundId}>
      <h3 style={{ margin: 0 }}>Lời mời tham gia nhóm duyệt</h3>
      <p>{i.ownerName} mời bạn duyệt các khoản chi của quỹ “{i.fundName}”. Mỗi khoản chi cần 3 trong 5 người duyệt. Bạn nên nhận lời nếu sẵn sàng đọc kỹ từng đề nghị.</p>
      <div style={row}><button onClick={() => void send('respond', { fundId: i.fundId, accept: true }).then(() => load('Bạn đã vào nhóm duyệt.'), e => load(e.message))}>Nhận lời</button>
        <button className={styles.secondary} style={{ marginTop: 0 }} onClick={() => void send('respond', { fundId: i.fundId, accept: false }).then(() => load('Đã từ chối lời mời.'), e => load(e.message))}>Từ chối</button></div>
    </article>)}

    {toVote.length > 0 && <p style={{ ...ok, background: '#33264f' }}><strong>Có {toVote.length} đề nghị đang chờ bạn duyệt.</strong> Đọc kỹ người nhận, số tài khoản và số tiền trước khi bấm.</p>}

    {data.myFunds.map(f => <article className={styles.fund} key={f.fundId}>
      <h3 style={{ margin: '0 0 10px' }}>{f.name}</h3>
      <Figures f={f} />
      {!f.incomeKnown && <p><small>Quỹ này chưa kết nối nhận tiền nên chưa có tiền để đề nghị chi.</small></p>}
      <Group fund={f} size={data.groupSize} reload={load} />
      {f.ready && <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', minHeight: 44, fontWeight: 700 }}>Lập đề nghị chi mới</summary>
        <ProposalForm fund={f} onDone={load} /></details>}
      <Outflows f={f} fund={f} fundId={f.fundId} proposals={data.proposals} reload={load} canClassify />
    </article>)}

    {data.approverOf.map(f => <article className={styles.fund} key={'a' + f.fundId}>
      <h3 style={{ margin: '0 0 10px' }}>{f.fundName} <small>(bạn trong nhóm duyệt của {f.ownerName})</small></h3>
      <Figures f={f} />
      <Outflows f={f} fundId={f.fundId} proposals={data.proposals} reload={load} canClassify={false} />
    </article>)}

    <h3 style={{ marginTop: 24 }}>Các đề nghị ({data.proposals.length})</h3>
    {data.proposals.length === 0 && <p>Chưa có đề nghị chi nào.</p>}
    {[...data.proposals].sort((a, b) => Number(b.canVote || b.canReport) - Number(a.canVote || a.canReport)).map(p => <ProposalCard key={p.id + p.version} p={p} fund={fundOf.get(p.fundId)} reload={load} />)}
    <a href="/disbursements" style={{ color: '#c7b8ff' }}>Xem trang công khai các đề nghị chi</a>
  </section>;
}
