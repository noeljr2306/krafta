import type { Metadata } from "next";
import { Archivo, Source_Sans_3 } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers/session-provider";
import { Nav } from "@/components/layout/nav";
import { Toaster } from "@/components/ui/sonner";

const display = Archivo({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  variable: "--font-display",
  display: "swap",
});

const body = Source_Sans_3({
  subsets: ["latin", "latin-ext"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "KRAFTA – Local services, done right",
  description:
    "KRAFTA connects homeowners and businesses with verified local technicians for reliable repairs and maintenance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body suppressHydrationWarning className="antialiased">
        <Providers>
          <Nav />
          {children}
          <Toaster theme="light" position="top-center" richColors closeButton />
        </Providers>
      </body>
    </html>
  );
}
