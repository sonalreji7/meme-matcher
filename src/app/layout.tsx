import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { Anek_Malayalam, Noto_Sans_Malayalam } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";

/**
 * Fonts (PROJECT §11): Malayalam-capable pair via next/font — self-hosted
 * at build time, works fully offline. Applied as CSS variables, consumed
 * by globals.css tokens. Verified against installed Next 16.5.1 font data.
 */
const anekMalayalam = Anek_Malayalam({
  subsets: ["latin", "malayalam"],
  weight: ["600", "700", "800"],
  variable: "--font-anek-malayalam",
  display: "swap",
});

const notoSansMalayalam = Noto_Sans_Malayalam({
  subsets: ["latin", "malayalam"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans-malayalam",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Meme Matcher",
  description:
    "A camera game: pull a face, get matched to a Malayalam meme. Your camera stays on this device.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Opt into dynamic rendering so the proxy-issued CSP nonce can be
  // applied to every response (guides/content-security-policy.md).
  await connection();
  return (
    <html lang="en" className={`${anekMalayalam.variable} ${notoSansMalayalam.variable}`}>
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
