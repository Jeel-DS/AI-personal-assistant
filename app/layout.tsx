import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "LifeOS AI — Your personal command center", description: "A calm, focused operating system for your goals and daily work." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
