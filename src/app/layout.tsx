import type { Metadata } from "next";
import localFont from "next/font/local";
import { AuthProvider } from "@/lib/auth-context";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import "./globals.css";

/**
 * Inter is bundled locally via @fontsource-variable/inter so the build
 * never depends on reaching fonts.googleapis.com (offline-safe).
 * This still uses next/font for self-hosting + automatic fallback metrics.
 */
const inter = localFont({
  src: "../fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
  fallback: [
    "-apple-system",
    "BlinkMacSystemFont",
    "Segoe UI",
    "Roboto",
    "Helvetica Neue",
    "Arial",
    "sans-serif",
  ],
});

export const metadata: Metadata = {
  title: "Medora — Smarter Healthcare for Healthier Lives",
  description:
    "Medora is an AI-powered healthcare platform that connects patients, doctors, and healthcare teams through intelligent, streamlined clinical workflows.",
  openGraph: {
    title: "Medora — Smarter Healthcare for Healthier Lives",
    description:
      "An AI-driven healthcare platform for clinical workflows, patient records, and connected care.",
    type: "website",
  },
};

/**
 * Synchronous pre-paint theme initializer.
 * Defaults to "light" for first-time visitors and restores saved "dark"
 * before first paint so there is no white flash on refresh.
 */
const THEME_INIT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var t=localStorage.getItem(k);var v=(t==="dark"||t==="light")?t:"light";document.documentElement.setAttribute("data-theme",v);}catch(e){document.documentElement.setAttribute("data-theme","light");}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-background text-foreground antialiased">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
