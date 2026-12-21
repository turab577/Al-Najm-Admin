import { Plus_Jakarta_Sans, Outfit } from "next/font/google";
import "./globals.css";

const sans = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--sans" });
const display = Outfit({ subsets: ["latin"], weight: ["600", "700"], variable: "--display" });

export const metadata = { title: "Al-Najm Admin", robots: { index: false } };

export default function RootLayout({ children }) {
  return <html lang="en" className={`${sans.variable} ${display.variable}`}><body>{children}</body></html>;
}
