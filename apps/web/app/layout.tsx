import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Matchpoint',
  description: 'Introductions between verified African startups and the investors who fit them.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
