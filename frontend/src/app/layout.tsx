import type { Metadata, Viewport } from "next";
import { Hind_Siliguri, Inter } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const hind = Hind_Siliguri({ variable: "--font-hind", subsets: ["bengali", "latin"], weight: ["400", "500", "600"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "DoctorVibe — Less Paperwork. More Patient Care.", template: "%s · DoctorVibe" },
  description:
    "A digital practice workspace for doctors in Bangladesh: professional prescriptions, patient history, medicine search, chambers and follow-ups.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: "#0f5c5c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${hind.variable}`}>
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
