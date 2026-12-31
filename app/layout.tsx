import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "react-hot-toast";
import RefreshNudge from "@/components/layout/refresh-nudge";
import RegisterServiceWorker from "@/components/pwa/register-sw";
import { config } from "@/config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: config.appName,
    template: `%s · ${config.appName}`,
  },
  description: "Counter, inventory and finance for Fire Bun.",
  applicationName: config.appName,
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: config.appName,
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#141210",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The on-screen keyboard shrinks the layout so sheet footers stay reachable.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <RegisterServiceWorker />
        <RefreshNudge />
        <Toaster
          position="top-center"
          containerStyle={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
          // Errors stay longer: a failed save or print has to be read, not glimpsed.
          toastOptions={{ duration: 3000, className: "text-sm", error: { duration: 6000 } }}
        />
      </body>
    </html>
  );
}
