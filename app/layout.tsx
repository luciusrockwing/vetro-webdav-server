import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'WebDAV Shard Studio',
  description:
    'Low-RAM USB WebDAV server plugin generator and .vplugin packager for Vetro on Samsung Tizen TVs.',
  openGraph: {
    title: 'WebDAV Shard Studio',
    description:
      'Low-RAM USB WebDAV server plugin generator and .vplugin packager for Vetro on Samsung Tizen TVs.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'WebDAV Shard Studio',
    description:
      'Low-RAM USB WebDAV server plugin generator and .vplugin packager for Vetro on Samsung Tizen TVs.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F8FAFC] font-sans text-[#0F172A] antialiased selection:bg-[#2563EB]/15 selection:text-[#0F172A]"
      >
        {children}
      </body>
    </html>
  );
}
