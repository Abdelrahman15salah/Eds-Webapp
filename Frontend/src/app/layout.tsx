import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import VisitTracker from "@/components/VisitTracker";
import CursorField from "@/components/fx/CursorField";
import { THEME_SCRIPT } from "@/lib/theme";
import { EARLY_ME_SCRIPT } from "@/lib/earlyStart";
import RouteProgress from "@/components/fx/RouteProgress";
import "./globals.css";
import "./fx.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Exotic Dental Solutions", template: "%s | Exotic Dental Solutions" },
  description: "Digital dentistry, CAD/CAM design, education and fabrication in one workflow built around precision.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.variable} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* picks light or dark before the first paint, so there is no flash */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EARLY_ME_SCRIPT }} />
      </head>
      <body>
        <AuthProvider>
          <CursorField />
          <RouteProgress />
          <VisitTracker />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
