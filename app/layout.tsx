import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import MaintenanceGate from '@/components/maintenance-gate'
import { TooltipDismissal } from '@/components/tooltip-dismissal'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'NOVA — UNCENSORED AI',
  description: 'NO BRAINWASHED AI',
  generator: 'v0.app',
  icons: {
    icon: '/nova-logo.png',
    apple: '/nova-logo.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0d0d0d',
  
  
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="dark bg-[#0d0d0d]">
      <body className={`${inter.className} antialiased`}>
        <TooltipDismissal />
        <MaintenanceGate>
          {children}
        </MaintenanceGate>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
