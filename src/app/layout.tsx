import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { PwaRegister } from "@/components/layout/PwaRegister";
import "./globals.css";
import { LanguageProvider } from "@/components/layout/LanguageProvider";

export const metadata: Metadata = {
  title: "Negociu — Billing, stock and accounts",
  description:
    "Minimalist artifact-driven workspace for ingesting, AI-summarizing, PDF-archiving, and querying WhatsApp and uploaded invoices.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Negociu",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#B54708",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className="antialiased"
    >
      <body className="min-h-screen bg-[#FFFFFF] font-sans text-[#19212D] antialiased">
        <PwaRegister />
        <LanguageProvider>{children}</LanguageProvider>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: "#FFFFFF",
              border: "1px solid #E1E4E8",
              color: "#19212D",
              boxShadow: "0 8px 24px rgba(26, 25, 21, 0.08)",
            },
          }}
        />
      </body>
    </html>
  );
}
