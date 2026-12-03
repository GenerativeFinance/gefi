import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GeFi Platform",
  description:
    "Financial model workspace with explicit calculation, research and evidence capabilities.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-950 text-slate-100">{children}</body>
    </html>
  );
}
