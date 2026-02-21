import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import SubNav from "@/components/SubNav";
import ErrorBoundary from "@/components/ErrorBoundary";
import { EntityProvider } from "@/contexts/EntityContext";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Quilam Covenant Dashboard",
  description: "Quilam securitisation facility monitoring tool",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-slate-950 text-slate-100`}
      >
        <EntityProvider>
          <Header />
          <SubNav />
          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <ErrorBoundary>{children}</ErrorBoundary>
          </main>
        </EntityProvider>
      </body>
    </html>
  );
}
