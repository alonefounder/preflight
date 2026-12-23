import './globals.css';

export const metadata = {
  title: 'Preflight — catch what your AI coding tool got almost right, before it ships',
  description: 'A pre-ship checker for AI-generated projects. Paste a GitHub repo URL or drop a folder: rule-based checks, a Ship / Fix first / Do not ship verdict, and a shareable report. Runs entirely in your browser.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
