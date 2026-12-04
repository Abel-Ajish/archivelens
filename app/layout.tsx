import type { Metadata } from "next";
import { EB_Garamond, Manrope } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Header } from "@/components/navigation/header";
import { Footer } from "@/components/layout/footer";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { KeyboardShortcuts } from "@/components/ui/keyboard-shortcuts";
import { OfflineBanner } from "@/components/ui/offline-detector";
import { ToastRegion } from "@/components/ui/toast";

const ebGaramond = EB_Garamond({
  subsets: ["latin"],
  variable: "--font-eb-garamond",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "ArchiveLens — See the web through time",
    template: "%s · ArchiveLens",
  },
  description:
    "Explore, revisit, and compare historical versions of websites preserved across global web archives.",
  openGraph: {
    title: "ArchiveLens — See the web through time",
    description:
      "Explore, revisit, and compare historical versions of websites preserved across global web archives.",
    type: "website",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('archivelens-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${ebGaramond.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-screen flex-col bg-linen font-sans text-ink">
        <OfflineBanner />
        <Header />
        <main className="flex-1">
          <ErrorBoundary>{children}</ErrorBoundary>
        </main>
        <Footer />
        <ToastRegion />
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <KeyboardShortcuts />
          </Suspense>
        </ErrorBoundary>
      </body>
    </html>
  );
}
