'use client';
import { useEffect, useState } from 'react';
import Simulation from './simulation';
import LiveFunds from './live-funds';
export default function DonatePage() {
  const [live, setLive] = useState(false);
  useEffect(() => { setLive(new URLSearchParams(window.location.search).get('mode') === 'live'); }, []);
  return <>
    <nav aria-label="Chế độ quyên góp" style={{ padding: '20px 24px', background: '#101626', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
      <a href="/donate" aria-current={!live ? 'page' : undefined} style={{ color: !live ? '#fff' : '#b9afd8' }}>Thử quyên góp mô phỏng</a>
      <a href="/donate?mode=live" aria-current={live ? 'page' : undefined} style={{ color: live ? '#fff' : '#b9afd8' }}>Chọn quỹ · Chuyển khoản thật</a>
    </nav>
    {live ? <LiveFunds /> : <Simulation />}
  </>;
}
