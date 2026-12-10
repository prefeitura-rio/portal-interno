import { CSP_NONCE_HEADER } from '@/lib/csp'
import type { Metadata } from 'next'
import { ThemeProvider } from 'next-themes'
import { Geist, Geist_Mono } from 'next/font/google'
import { headers } from 'next/headers'
import './globals.css'

// O nonce da CSP é novo a cada requisição (src/middleware.ts) e o Next só o põe
// nos scripts de uma página renderizada na requisição: página estática sairia
// com scripts sem nonce, e a CSP os bloquearia (DEV-1072)
export const dynamic = 'force-dynamic'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Portal Interno',
  description: 'Portal Interno do Admin',
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const nonce = (await headers()).get(CSP_NONCE_HEADER) ?? undefined

  return (
    <html
      lang="en"
      className="notranslate"
      translate="no"
      suppressHydrationWarning
    >
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          nonce={nonce}
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
