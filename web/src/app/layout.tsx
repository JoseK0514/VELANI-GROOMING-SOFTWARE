import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { languageAsked } from "@/core/publicPages";
import "./globals.css";
import "./account.css";
import "./info.css";
import "./booking.css";
import "./clients.css";
import "./motion.css";
import "./options.css";
import "./payments.css";
import "./public.css";
import "./setup.css";

export const metadata: Metadata = {
  title: "PomBop",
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
  const language = languageAsked(undefined, (await headers()).get("accept-language"));
  return (
    <html lang={language}>
      <body>{children}</body>
    </html>
  );
}
