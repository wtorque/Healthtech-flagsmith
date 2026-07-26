import type { Metadata, Viewport } from "next";
import { Inter, Manrope } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#2563EB",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: {
    default: "Hospital OS — Enterprise Healthcare Platform",
    template: "%s | Hospital OS",
  },
  description:
    "Hospital OS is a premium enterprise-grade hospital operating system that powers clinical workflows, patient management, billing, pharmacy, and analytics for leading healthcare institutions.",
  keywords: ["hospital management", "healthcare software", "HMS", "patient management", "clinical workflow"],
  authors: [{ name: "Hospital OS" }],
  creator: "Hospital OS",
  robots: "noindex, nofollow", // private enterprise app
  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${manrope.variable} h-full dark`}
      suppressHydrationWarning
      style={{ colorScheme: 'dark' }}
    >
      <body className="min-h-full antialiased bg-black">
        {children}
      </body>
    </html>
  );
}
