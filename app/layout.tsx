import type { Viewport } from "next";
import { Bodoni_Moda, IBM_Plex_Mono, Instrument_Sans, Khand, Rozha_One } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-sans" });
// both from Indian Type Foundry: a poster serif for headings, and a narrow signboard face for dishes
const display = Rozha_One({ subsets: ["latin", "latin-ext"], weight: "400", variable: "--font-display" });
const name = Khand({ subsets: ["latin", "latin-ext"], weight: ["600", "700"], variable: "--font-name" });
// restaurant names. Without its "opsz" axis, which thins the fine strokes in large sizes until they vanish
const place = Bodoni_Moda({ subsets: ["latin", "latin-ext"], variable: "--font-place" });
const mono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["500", "600"], variable: "--font-mono" });

export const metadata = {
  title: "Twiggy Genie", description: "Ask for food in your own words, check the ticket, and approve it before anything is ordered",
  other: { "darkreader-lock": "true" }, // the Dark Reader extension would recolour the food photos and the ticket
};
export const viewport: Viewport = {
  themeColor: "#dcebcb",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    // extensions add attributes to <html> before React loads; this ignores those, on this one element only
    <html lang="en" className={`${sans.variable} ${display.variable} ${name.variable} ${place.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
