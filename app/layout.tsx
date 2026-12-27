import type { Viewport } from "next";
import { IBM_Plex_Mono, Instrument_Sans, Newsreader } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-sans" });
const serif = Newsreader({ subsets: ["latin"], variable: "--font-serif", axes: ["opsz"] });
const mono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = {
  title: "Twiggy Genie", description: "Ask for food in your own words, check the ticket, and approve it before anything is ordered",
  other: { "darkreader-lock": "true" }, // Twiggy has its own dark theme, so the Dark Reader extension should leave it alone
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f7f3ea" }, { media: "(prefers-color-scheme: dark)", color: "#161815" }],
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    // extensions add attributes to <html> before React loads; this ignores those, on this one element only
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
