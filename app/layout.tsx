import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Storybook Manor — 3D Second Brain',
  description:
    'Explorable multi-floor 3D storybook manor knowledge base with a customizable pixelized fairy avatar, room sub-agents, and an interactive LangGraph StateGraph studio.',
  openGraph: {
    title: 'Storybook Manor — 3D Second Brain',
    description:
      'Explorable multi-floor 3D storybook manor knowledge base with a customizable pixelized fairy avatar, room sub-agents, and an interactive LangGraph StateGraph studio.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Storybook Manor — 3D Second Brain',
    description:
      'Explorable multi-floor 3D storybook manor knowledge base with a customizable pixelized fairy avatar, room sub-agents, and an interactive LangGraph StateGraph studio.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:wght@400;600;700&family=JetBrains+Mono:wght@400;500&family=Nunito:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#f5ede0] text-[#2e261f] overflow-hidden selection:bg-[#d89aa0]/40"
      >
        {children}
      </body>
    </html>
  );
}
