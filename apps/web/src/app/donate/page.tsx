import type { Metadata } from 'next';
import LiveFunds from './live-funds';

export const metadata: Metadata = { title: 'Ủng hộ · Relief Transparency' };

// Kept for links shared before fund pages existed (including private lookup links).
export default function DonatePage() { return <LiveFunds />; }
