import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import "./globals.css";
import "./info.css";
import "./booking.css";
import "./clients.css";
import "./motion.css";
import "./payments.css";
import "./setup.css";

export const metadata: Metadata = {
  title: "VELANI Groom",
  description: "The day at a grooming salon: who is arriving, who is in the salon and who is ready.",
  robots: { index: false, follow: false },
  referrer: "strict-origin-when-cross-origin",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The browser's own bars take the page's color. These two match --screen in globals.css; change them together.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The page opens in the browser's language. The app sets it again once it runs.
  const accepted = (await headers()).get("accept-language") ?? "";
  const language = accepted.trim().toLowerCase().startsWith("es") ? "es" : "en";
  return (
    <html lang={language}>
      <body>{children}</body>
    </html>
  );
}
