import { SSO_LOGOUT_ROUTE } from '@/constants/url'
import { useCallback, useEffect, useRef } from 'react'

const CHECK_INTERVAL_MS = 60_000

/**
 * Enquanto a aba privada está aberta, pede renovação a cada 60 s e ao voltar
 * para a aba. O POST não chama o Keycloak se o access ainda tem mais de 60 s.
 * 401 (refresh morto) vai ao logout SSO. 503 e falha de rede não deslogam.
 */
export function useTokenRefresh(): void {
  const inFlight = useRef(false)
  const stopped = useRef(false)

  const checkAndRefreshToken = useCallback(async () => {
    if (inFlight.current || stopped.current) return
    inFlight.current = true
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      })

      if (response.status === 401) {
        stopped.current = true
        window.location.assign(SSO_LOGOUT_ROUTE)
      }
    } catch {
      // Rede: a próxima verificação tenta de novo. Não desloga.
    } finally {
      inFlight.current = false
    }
  }, [])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkAndRefreshToken()
      }
    }

    const intervalId = setInterval(checkAndRefreshToken, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [checkAndRefreshToken])
}
