import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Saarthi — Intelligent Emergency Response",
  description:
    "Call Center, Hospital Portal, and Ambulance Mobile App powered by OpenAI & Amazon Location Service.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
