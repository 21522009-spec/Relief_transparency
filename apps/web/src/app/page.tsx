import { redirect } from 'next/navigation';

// The site starts at the fund list.
export default function Home() { redirect('/funds'); }
