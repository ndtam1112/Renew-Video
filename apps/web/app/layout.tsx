import './globals.css';
import type { ReactNode } from 'react';

export const metadata = {
  title: 'Local AI Video Recreation Studio',
  description: 'Offline video recreation studio powered by local AI, local storage, and local rendering.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
