export type ConfirmationSource = 'sepay' | 'manual' | 'simulator' | null;
export function confirmationText(source: ConfirmationSource) {
  if (source === 'simulator') return 'Khớp tài khoản, số tiền và mã chuyển khoản trong trình mô phỏng cục bộ. Không nhận tiền thật.';
  return source === 'sepay'
    ? 'Đã tự động đối soát qua SePay Test mode; không xác nhận tiền thật đã nhận.'
    : source === 'manual'
      ? 'Đã được quản trị viên xác nhận thủ công trong sổ mô phỏng; không xác nhận tiền thật đã nhận.'
      : 'Đã xác nhận trong sổ mô phỏng; không xác nhận tiền thật đã nhận.';
}
export const webhookReasons: Record<string, string> = {
  campaign_mock_only: 'Đợt này chỉ đối soát thủ công trong Test',
  confirmed: 'Đối soát thành công', unmatched_code: 'Không khớp mã yêu cầu',
  amount_mismatch: 'Số tiền không khớp', wrong_bank: 'Sai ngân hàng',
  wrong_account: 'Sai tài khoản', wrong_va: 'Sai tài khoản ảo (VA)',
  outgoing: 'Giao dịch tiền ra', duplicate_reference: 'Trùng mã tham chiếu',
  final_state: 'Yêu cầu đã có trạng thái cuối', reference_used: 'Tham chiếu đã được sử dụng',
};

// One request at a time; stop on final status or disposal. No tokens are logged.
export function pollDonation<T extends { status: string }>(options: {
  read: (signal: AbortSignal) => Promise<T>;
  update: (value: T) => void;
  failed: () => void;
  visible: () => boolean;
}) {
  let stopped = false;
  let failures = 0;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = (delay: number) => { timer = setTimeout(() => { void tick(); }, delay); };
  async function tick() {
    if (stopped) return;
    if (!options.visible()) { schedule(5000); return; }
    request = new AbortController();
    const timeout = setTimeout(() => request?.abort(), 10000);
    try {
      const value = await options.read(request.signal);
      if (stopped) return;
      failures = 0;
      options.update(value);
      if (value.status !== 'pending') { stopped = true; return; }
    } catch {
      if (stopped) return;
      failures++;
      options.failed();
    } finally { clearTimeout(timeout); }
    if (!stopped) schedule(Math.min(30000, 5000 * 2 ** Math.min(failures, 3)));
  }
  schedule(5000);
  return () => { stopped = true; clearTimeout(timer); request?.abort(); };
}
