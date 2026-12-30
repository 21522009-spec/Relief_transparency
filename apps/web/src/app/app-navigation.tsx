"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppNavigation({ ownerPortal = false }: { ownerPortal?: boolean }) {
  const path = usePathname();
  // The three main areas come first; blockchain evidence and simulation stay available as secondary items.
  const main = [["/funds", "♡", "Khám phá quỹ"], ["/owners", "◈", "Quản lý quỹ"], ["/huong-dan", "?", "Hướng dẫn"]];
  const items = ownerPortal ? [...main, ["/disbursements", "↗", "Giải ngân VND"], ["/transparency", "▤", "Bằng chứng kỹ thuật"], ["/donate", "◇", "Thử mô phỏng"]]
    : [...main, ["/disbursements", "↗", "Giải ngân VND"], ["/transparency", "▤", "Bằng chứng kỹ thuật"], ["/", "◈", "Tổng quan blockchain"], ["/donate", "◇", "Thử mô phỏng"], ["/admin/payments", "▤", "Đối soát mô phỏng"]];
  const current = (href: string) => href === "/" ? path === "/" : path === href || path.startsWith(href + "/") || (href === "/funds" && path.startsWith("/receipts/"));
  return <aside className="app-sidebar">
    <Link href="/" className="app-brand"><span className="brand-mark">R</span><span>RELIEF<span className="brand-caption">TRANSPARENCY</span></span></Link>
    <p className="nav-caption">KHÔNG GIAN LÀM VIỆC</p>
    <nav aria-label="Điều hướng chính">{items.map(([href, icon, label]) => <Link key={href} href={href} aria-current={current(href) ? "page" : undefined}><span aria-hidden="true">{icon}</span>{label}</Link>)}</nav>
    <div className="sidebar-note"><span className="badge">RELIEF TRANSPARENCY</span><p>Minh bạch dòng tiền.<br />Bảo vệ dữ liệu cá nhân.</p><small>rVND là token thử nghiệm. Chuyển khoản VND thật là luồng riêng, chỉ mở cho quỹ đã xác minh.</small></div>
  </aside>;
}
