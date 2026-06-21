'use client'

import { ThemeProvider as NextThemesProvider } from 'next-themes'
import { Toaster as Sonner } from '@/components/ui/sonner'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
      <Sonner richColors closeButton position="top-right" />
    </NextThemesProvider>
  )
}
