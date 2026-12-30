import { liveApi } from '@/lib/live-api';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ parts: string[] }> };
export async function GET(request: Request, context: Context) { return liveApi(request, (await context.params).parts); }
export async function POST(request: Request, context: Context) { return liveApi(request, (await context.params).parts); }
