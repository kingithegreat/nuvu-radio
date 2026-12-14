import type { Metadata, Viewport } from "next";
import { Bangers, Bebas_Neue, Caveat, Manrope, Orbitron, Playfair_Display, Unbounded } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { AdultGate } from "@/components/player/AdultGate";
import { PlayerBar } from "@/components/player/PlayerBar";
import { PlayerProvider } from "@/components/player/PlayerProvider";
import { InstallPrompt } from "@/components/InstallPrompt";
import { ServiceWorker } from "@/components/ServiceWorker";
import { siteUrl } from "@/lib/site";
import { getRepo } from "@/lib/data/repo";
import { getNowPlaying } from "@/lib/now-playing";
import "./globals.css";

const display = Unbounded({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-display", display: "swap" });
const body = Manrope({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-body", display: "swap" });
const hiphop = Bangers({ subsets: ["latin"], weight: "400", variable: "--font-hiphop", display: "swap" });
const soul = Playfair_Display({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-soul", display: "swap" });
const lofi = Caveat({ subsets: ["latin"], weight: "700", variable: "--font-lofi", display: "swap" });
const electro = Orbitron({ subsets: ["latin"], weight: ["600", "800"], variable: "--font-electro", display: "swap" });
const rock = Bebas_Neue({ subsets: ["latin"], weight: "400", variable: "--font-rock", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  openGraph: { siteName: "Nuvu Radio", type: "website" },
  title: "Nuvu Radio — live, independent, free",
  description: "Nuvu Radio (NOO-voo): one live station where everyone hears the same track at the same moment. New independent artists, free to listen, free to upload.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Nuvu", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#0A0A12", width: "device-width", initialScale: 1, viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initial = await getNowPlaying(await getRepo()).catch(() => null);
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${hiphop.variable} ${soul.variable} ${lofi.variable} ${electro.variable} ${rock.variable}`}>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <PlayerProvider initial={initial}>
          <Header />
          <div id="main">{children}</div>
          <Footer />
          <PlayerBar />
          <AdultGate />
        </PlayerProvider>
        <InstallPrompt />
        <ServiceWorker />
      </body>
    </html>
  );
}
