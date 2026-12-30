import { notFound } from 'next/navigation';
import OwnerPortal from './portal';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (!['local-preview', 'public-draft'].includes(process.env.OWNER_PORTAL_MODE || '')) notFound();
  return <OwnerPortal />;
}
