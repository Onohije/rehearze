import type { Metadata } from "next";
// Fonts come from npm packages (bundled into the build), not from Google at build time,
// so Docker and CI builds need no internet access to render the design.
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "./globals.css";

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
