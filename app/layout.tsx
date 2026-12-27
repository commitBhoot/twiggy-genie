import type { Viewport } from "next";
import { Bricolage_Grotesque, IBM_Plex_Mono, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-sans" });
const display = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], variable: "--font-display", axes: ["opsz"] });
const mono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = {
  title: "Twiggy Genie", description: "Ask for food in your own words, check the ticket, and approve it before anything is ordered",
  other: { "darkreader-lock": "true" }, // the Dark Reader extension would recolour the food photos and the ticket
};
export const viewport: Viewport = {
  themeColor: "#fffdfb",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    // extensions add attributes to <html> before React loads; this ignores those, on this one element only
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
