import './globals.css';

export const metadata = { title: 'Listing TV', description: 'Property display and buyer Q&A' };
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b1f33' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
