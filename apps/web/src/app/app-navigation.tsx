"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppNavigation({ ownerPortal = false }: { ownerPortal?: boolean }) {
  const path = usePathname();
  const items = ownerPortal ? [["/donate", "♡", "Quyên góp"], ["/owners", "◈", "Chủ quỹ"], ["/transparency", "▤", "Nhật ký rVND"], ["/disbursements", "↗", "Giải ngân VND"]] : [["/", "◈", "Tổng quan blockchain"], ["/donate", "♡", "Quyên góp"], ["/transparency", "▤", "Nhật ký rVND"], ["/disbursements", "↗", "Giải ngân VND"], ["/admin/payments", "▤", "Đối soát mô phỏng"]];
  return <aside className="app-sidebar">
    <Link href="/" className="app-brand"><span className="brand-mark">R</span><span>RELIEF<span className="brand-caption">TRANSPARENCY</span></span></Link>
    <p className="nav-caption">KHÔNG GIAN LÀM VIỆC</p>
    <nav aria-label="Điều hướng chính">{items.map(([href, icon, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}><span aria-hidden="true">{icon}</span>{label}</Link>)}</nav>
    <div className="sidebar-note"><span className="badge">RELIEF TRANSPARENCY</span><p>Minh bạch dòng tiền.<br />Bảo vệ dữ liệu cá nhân.</p><small>rVND là token thử nghiệm. Chuyển khoản VND thật là luồng riêng, chỉ mở cho quỹ đã xác minh.</small></div>
  </aside>;
}
