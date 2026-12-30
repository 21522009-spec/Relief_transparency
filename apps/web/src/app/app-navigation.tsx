"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppNavigation() {
  const path = usePathname();
  const items = [["/funds", "♡", "Khám phá quỹ"], ["/owners", "◈", "Quản lý quỹ"], ["/disbursements", "↗", "Giải ngân"], ["/huong-dan", "?", "Hướng dẫn"]];
  const current = (href: string) => path === href || path.startsWith(href + "/") || (href === "/funds" && path.startsWith("/receipts/"));
  return <aside className="app-sidebar">
    <Link href="/funds" className="app-brand"><span className="brand-mark">R</span><span>RELIEF<span className="brand-caption">TRANSPARENCY</span></span></Link>
    <p className="nav-caption">MENU</p>
    <nav aria-label="Điều hướng chính">{items.map(([href, icon, label]) => <Link key={href} href={href} aria-current={current(href) ? "page" : undefined}><span aria-hidden="true">{icon}</span>{label}</Link>)}</nav>
    <div className="sidebar-note"><span className="badge">RELIEF TRANSPARENCY</span><p>Minh bạch dòng tiền.<br />Bảo vệ dữ liệu cá nhân.</p><small>Tiền đi thẳng từ ngân hàng của bạn vào tài khoản của quỹ. Chỉ quỹ đã xác minh tài khoản mới nhận ủng hộ.</small></div>
  </aside>;
}
