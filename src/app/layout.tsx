import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DALAL · Order confirmation',
  description: 'A private workspace for cash-on-delivery order confirmations.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
