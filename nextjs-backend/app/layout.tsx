import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Nova PetzLife API",
  description: "Next.js Backend API for Nova PetzLife",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
