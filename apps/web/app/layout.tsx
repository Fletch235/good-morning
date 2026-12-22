import type { Metadata } from "next";
import type { ReactNode } from "react";
import AuthHashErrorRedirect from "@/components/AuthHashErrorRedirect";
import Header from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Good Morning",
  description: "Daily study for aspiring software engineers.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Header />
        <AuthHashErrorRedirect />
        <main>{children}</main>
      </body>
    </html>
  );
}
