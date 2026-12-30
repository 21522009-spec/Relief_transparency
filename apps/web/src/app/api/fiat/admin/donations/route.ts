import { listDonations } from '@/lib/fiat-store';
import { fiatResponse, guardLocal, guardAdmin } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return fiatResponse(() => { guardLocal(request); guardAdmin(request); return listDonations(); });
}
