import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

// Plus Jakarta Sans — display face for headings, hero, company names.
// Cleaner geometric construction than Space Grotesk, weight 800 available
// (Space Grotesk only goes to 700), crisper at large display sizes.
const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: "DevSignal — GTM Signal Tracker for DevTool Companies",
  description:
    "Free, open-source GTM scorecard for DevTool companies. GitHub health + community buzz + content landscape + package adoption + search visibility → one actionable scorecard with LLM-powered cross-signal insights.",
  keywords: ["devtools", "gtm", "github analytics", "developer marketing", "devrel"],
  openGraph: {
    title: "DevSignal — GTM Signal Tracker for DevTool Companies",
    description:
      "Paste your GitHub URL, get a cross-signal GTM scorecard in ~15 seconds. Free alternative to Common Room.",
    type: "website",
    siteName: "DevSignal",
    url: APP_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: "DevSignal — GTM Signal Tracker for DevTool Companies",
    description: "Paste your GitHub URL, get a cross-signal GTM scorecard in ~15 seconds.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plusJakarta.variable} ${geistMono.variable} dark`}
      // Inter for the sans body var; Plus Jakarta Sans for --font-display (headings,
      // hero, company names); Geist Mono for numbers. Pointing --font-geist-sans at
      // Inter means every consumer switches with no per-component edits.
      style={{
        ["--font-geist-sans" as string]: "var(--font-inter)",
      }}
    >
      <body>
        {/* Apply the saved cockpit theme before paint so dark mode never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('ds-theme')==='dark')document.documentElement.classList.add('ds-dark')}catch(e){}" }} />
        {/* Phosphor icons — React 19 hoists these to <head> */}
        <link rel="stylesheet" href="https://unpkg.com/@phosphor-icons/web@2.1.1/src/regular/style.css" />
        <link rel="stylesheet" href="https://unpkg.com/@phosphor-icons/web@2.1.1/src/fill/style.css" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
