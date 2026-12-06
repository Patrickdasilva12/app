import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Mercado Inteligente", template: "%s · Mercado Inteligente" },
  description: "Gestão inteligente para supermercados, mercados e mercearias.",
};

export const viewport: Viewport = { themeColor: "#5b36f2" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full">
      <body className="min-h-full">
        {children}
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
