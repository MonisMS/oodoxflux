import type { Metadata, Viewport } from "next";
import "@fontsource/noto-sans-devanagari/400.css";
import "@fontsource/noto-sans-devanagari/500.css";
import "@fontsource/noto-sans-devanagari/600.css";
import "@fontsource/noto-sans-devanagari/700.css";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource/noto-serif-devanagari/600.css";
import "./globals.css";
import { InstallApp } from "@/components/InstallApp";
import { Providers } from "@/components/Providers";
import { getLanguage } from "@/lib/language";

export const metadata: Metadata = {
  title: "Dharti Agri Rentals",
  description: "Farm machine rentals: booking, jobs and bills",
};

export const viewport: Viewport = { themeColor: "#263d21" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const language = await getLanguage();
  return (
    <html lang={language} className="antialiased">
      <body>
        <Providers language={language}>
          <InstallApp />
          {children}
        </Providers>
      </body>
    </html>
  );
}
