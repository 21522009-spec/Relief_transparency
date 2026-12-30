import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppNavigation } from "./app-navigation";
import "./globals.css";
import "./dashboard-theme.css";

export const metadata: Metadata = {
  title: "Relief Transparency",
  description: "Ủng hộ quỹ cứu trợ bằng ứng dụng ngân hàng và xem công khai từng khoản quỹ đã nhận, đã chi.",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="vi"><body>
    <AppNavigation />
    <div className="app-content">{children}</div>
  </body></html>;
}
