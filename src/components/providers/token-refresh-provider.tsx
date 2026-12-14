'use client'

import { useTokenRefresh } from '@/hooks/use-token-refresh'

interface TokenRefreshProviderProps {
  children: React.ReactNode
}

/**
 * Cobre as páginas privadas. Não dispara no mount: a navegação que abriu a
 * página já passou pelo middleware. O intervalo cobre quem fica na tela até
 * o access entrar na folga de 60 s.
 */
export function TokenRefreshProvider({ children }: TokenRefreshProviderProps) {
  useTokenRefresh()
  return <>{children}</>
}
