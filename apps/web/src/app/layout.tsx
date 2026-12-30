import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppNavigation } from "./app-navigation";
import "./globals.css";
import "./dashboard-theme.css";

export const metadata: Metadata = {
  title: "Relief Transparency — Public Dashboard",
  description: "Minh bạch quyên góp: chuyển khoản ngân hàng và bằng chứng rVND thử nghiệm được phân biệt rõ ràng.",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="vi"><body>
    <AppNavigation ownerPortal={process.env.OWNER_PORTAL_MODE === 'public-draft'} />
    <div className="app-content">{children}</div>
  </body></html>;
}
