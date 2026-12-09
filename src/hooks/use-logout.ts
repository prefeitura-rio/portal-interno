'use client'

import { SSO_LOGOUT_GOVBR_ROUTE, SSO_LOGOUT_ROUTE } from '@/constants/url'
import { isBrokerLogoutEnabled } from '@/lib/broker-logout'
import { buildGovbrLogoutUrl } from '@/lib/govbr-logout'
import { isGoogleChrome } from '@/lib/is-google-chrome'
import { useState } from 'react'

/** Tempo máximo esperando o logout do Gov.br no iframe. */
const BACKGROUND_LOGOUT_TIMEOUT_MS = 5000

/**
 * Logout do Gov.br num iframe oculto. Só funciona onde o cookie de terceiros
 * do Gov.br vai ao iframe, por isso é usado só no Google Chrome.
 */
function logoutFromGovbr(): Promise<void> {
  const govbrLogoutUrl = buildGovbrLogoutUrl()
  if (!govbrLogoutUrl) return Promise.resolve()

  return new Promise(resolve => {
    const iframe = document.createElement('iframe')
    iframe.style.display = 'none'
    iframe.src = govbrLogoutUrl

    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      iframe.remove()
      resolve()
    }
    iframe.onload = finish
    iframe.onerror = finish
    setTimeout(finish, BACKGROUND_LOGOUT_TIMEOUT_MS)
    document.body.appendChild(iframe)
  })
}

/**
 * Logout local (`/api/auth/logout`, que guarda o `id_token`) e navegação de
 * topo que encerra a sessão SSO do Keycloak. O Gov.br depende do navegador:
 *
 * - Google Chrome: logout do Gov.br no iframe e depois `/api/auth/sso-logout`
 *   (Keycloak → login do admin).
 * - Outros navegadores: `/api/auth/sso-logout/govbr` (Keycloak → Gov.br).
 *
 * Devolve `false` quando o logout local falha; o usuário permanece na página.
 */
export async function runSynchronizedLogout(): Promise<boolean> {
  if (isBrokerLogoutEnabled()) {
    // Sem o logout local antes: ele revoga a sessão do Keycloak, e o logout
    // pelo broker precisa dela viva (ver `@/lib/broker-logout`). Os cookies
    // são apagados pelo `/api/auth/sso-logout`, na navegação de topo.
    window.location.assign(SSO_LOGOUT_ROUTE)
    return true
  }

  try {
    await fetch('/api/auth/logout', { cache: 'no-store' })
  } catch (error) {
    console.error('Logout failed:', error)
    return false
  }

  if (isGoogleChrome()) {
    await logoutFromGovbr()
    window.location.assign(SSO_LOGOUT_ROUTE)
    return true
  }

  window.location.assign(SSO_LOGOUT_GOVBR_ROUTE)
  return true
}

/**
 * "Sair" do menu e da página de não autorizado.
 */
export function useLogout() {
  const [isLoading, setIsLoading] = useState(false)

  const handleLogout = async () => {
    if (isLoading) return
    setIsLoading(true)

    const proceeded = await runSynchronizedLogout()
    if (!proceeded) setIsLoading(false)
  }

  return {
    isLoading,
    handleLogout,
  }
}
