import type { Metadata } from "next";
import "./globals.css";

// No Google Fonts on purpose: the build then needs no internet access, which keeps Docker and CI builds reproducible.
export const metadata: Metadata = {
  title: "Rehearze",
  description: "Mock interviews that listen to your answers, with a debrief and CV fixes.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
