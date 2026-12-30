import { FiatError } from '../../../../../lib/fiat-error';
import { readVoucher } from '../../../../../lib/disbursement-store';
import { VOUCHER_EXT } from '../../../../../lib/voucher-file';
export const dynamic = 'force-dynamic';

// Serves a published voucher exactly as hashed. Sandboxed and never sniffed; PDFs download.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const v = readVoucher(id);
    const inline = v.type !== 'application/pdf';
    return new Response(new Uint8Array(v.bytes), { headers: {
      'Content-Type': v.type, 'Content-Length': String(v.bytes.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="chung-tu-${v.id}.${VOUCHER_EXT[v.type]}"`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox", 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache', 'X-Voucher-SHA256': v.sha256,
    } });
  } catch (error) {
    const status = error instanceof FiatError ? error.status : 500;
    return Response.json({ error: error instanceof FiatError ? error.message : 'Không thể tải chứng từ.' }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
}
