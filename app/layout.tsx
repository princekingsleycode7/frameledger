import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from 'next/font/google';
import { ClientErrorMonitor } from '@/components/ClientErrorMonitor';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FrameLedger — AI Creative Toolkit',
  description:
    'Turn reference videos into structured, editable storyboards, continuity profiles, approved visual references, and organized production ZIP packages.',
  openGraph: {
    title: 'FrameLedger — AI Creative Toolkit',
    description:
      'Turn reference videos into structured, editable storyboards, continuity profiles, approved visual references, and organized production ZIP packages.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FrameLedger — AI Creative Toolkit',
    description:
      'Turn reference videos into structured, editable storyboards, continuity profiles, approved visual references, and organized production ZIP packages.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body suppressHydrationWarning className="min-h-screen bg-[#f4f1ec] text-[#140e0b]">
        <ClientErrorMonitor>{children}</ClientErrorMonitor>
      </body>
    </html>
  );
}
