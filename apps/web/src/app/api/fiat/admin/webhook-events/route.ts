import { fiatResponse, guardAdmin, guardLocal } from '@/lib/fiat-security';
import { listSepayEvents } from '@/lib/fiat-store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return fiatResponse(() => { guardLocal(request); guardAdmin(request); return listSepayEvents(); });
}
