import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import MaintenanceGate from '@/components/maintenance-gate'
import { TooltipDismissal } from '@/components/tooltip-dismissal'
import { ThemeBoot } from '@/components/theme-boot'
import { THEME_INIT_SCRIPT } from '@/lib/theme'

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

/*
 * The theme is a per-tab preference held in localStorage, so the server cannot
 * know it. Both fields below therefore describe what to fall back to, and
 * `applyTheme()` in lib/theme.ts rewrites them once the stored value is read.
 *
 * `colorScheme` is `ColorSchemeEnum`, not a media-query object — see
 * `ColorSchemeEnum` in node_modules/next/dist/lib/metadata/types/metadata-types.d.ts
 * ('normal' | 'light' | 'dark' | 'light dark' | 'dark light' | 'only light').
 * Declaring both keeps native scrollbars, form controls and the caret legible
 * before hydration; the authoritative value comes from the
 * `html[data-theme]` rule in app/globals.css, which author CSS overrides.
 *
 * `themeColor` does accept a media-query array (`ThemeColorDescriptor[]`), so
 * each arm gets its own canvas and mobile browser chrome is never blank.
 */
export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f9' },
    { media: '(prefers-color-scheme: dark)', color: '#0d0d0d' },
  ],
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    /*
     * `data-theme` defaults to the registry default so the server-rendered
     * HTML already paints the right palette. The inline script below re-asserts
     * it from localStorage during HTML parsing, before the first paint, so a
     * reload never flashes the wrong theme.
     *
     * `suppressHydrationWarning` is required: the script mutates <html> before
     * React hydrates, so the DOM no longer matches the RSC payload.
     * See "Themes" and "Understanding suppressHydrationWarning" in
     * node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md
     *
     * The background used to be a hard-coded near-black background utility on
     * <html>; it is now painted from `--theme-canvas` by the `html` rule in
     * app/globals.css. (Naming that utility here would put it back in the
     * Tailwind output as a rule nothing uses.)
     */
    <html lang="en" className="dark" data-theme="dark" suppressHydrationWarning>
      <head>
        {/*
          Follows the InlineScript pattern in
          node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md.

          The `type` is deliberately different per render: the server emits
          `text/javascript` so the browser executes it during HTML parsing,
          while the client renders `text/plain` so React does not warn about
          having produced a `<script>` during render. `suppressHydrationWarning`
          goes on the script itself — that is the element whose output differs,
          so suppressing it on <html> alone leaves the mismatch reported here.
        */}
        <script
          type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body className={`${inter.className} antialiased`}>
        <TooltipDismissal />
        <ThemeBoot />
        <MaintenanceGate>
          {children}
        </MaintenanceGate>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
