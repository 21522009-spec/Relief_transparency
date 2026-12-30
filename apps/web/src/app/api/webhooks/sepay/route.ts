import { fiatResponse, guardLocal } from '@/lib/fiat-security';
import { readSepayEvent, sepayConfig } from '@/lib/sepay';
import { processSepayEvent } from '@/lib/fiat-store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  return fiatResponse(async () => {
    const config = sepayConfig();
    guardLocal(request);
    return processSepayEvent(await readSepayEvent(request, config.secret), config);
  });
}
