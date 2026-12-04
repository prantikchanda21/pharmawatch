import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Navigation } from '@/components/navigation';
import '@fontsource-variable/manrope';
import '@fontsource/instrument-serif/400-italic.css';
import './globals.css';
import './glass.css';
export const metadata: Metadata = {
  title: {
    default: 'PharmaWatch | Medicine safety observatory',
    template: '%s · PharmaWatch',
  },
  description:
    'Report suspected medicine side effects and explore safety signals across India.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/favicon.png', apple: '/icon-192.png' },
};
export const viewport: Viewport = {
  themeColor: '#04281e',
  width: 'device-width',
  initialScale: 1,
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark glass" suppressHydrationWarning>
      <body>
        <Navigation />
        <div id="content">{children}</div>
        <footer className="site-footer">
          <div>
            <strong>PharmaWatch</strong>
            <p>
              For reporting and research. This is not medical advice.
              Spontaneous reports do not establish causation or incidence.
            </p>
          </div>
          <nav aria-label="Footer">
            <Link href="/sources">Sources &amp; credits</Link>
            <Link href="/models">Methodology</Link>
          </nav>
        </footer>
      </body>
    </html>
  );
}
