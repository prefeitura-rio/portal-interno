import { jwtDecode } from 'jwt-decode'

/**
 * Configuração base para cookies de autenticação.
 * Aplicada consistentemente em todos os pontos: callback, refresh e middleware.
 */
export const AUTH_COOKIE_CONFIG = {
  httpOnly: true,
  secure: true, // Sempre true - aplicação roda em HTTPS em produção
  sameSite: 'lax' as const, // Proteção CSRF com flexibilidade
  path: '/',
} as const

/**
 * Nome do antigo cookie de cache do usuário do Heimdall.
 * Ele não é mais gravado nem lido: vinha do cliente sem assinatura e não pode
 * decidir papéis. O nome existe só para apagar o cookie legado (callback,
 * logout, middleware). O cache de `/users/me` fica na memória do servidor
 * (`src/lib/heimdall-user-cache.ts`).
 */
export const HEIMDALL_USER_COOKIE_NAME = 'heimdall_user'

/**
 * Retorna configuração completa para o cookie de access_token,
 * incluindo maxAge calculado a partir da expiração do JWT.
 *
 * @param token - O access token JWT
 * @returns Configuração de cookie com maxAge baseado no exp claim
 */
export function getAccessTokenCookieConfig(token: string) {
  try {
    const decoded = jwtDecode<{ exp: number }>(token)

    // Calcular maxAge em segundos até a expiração
    const now = Math.floor(Date.now() / 1000)
    const maxAge = decoded.exp - now

    // Log detalhado para debug do TTL
    const maxAgeMinutes = Math.floor(maxAge / 60)
    const maxAgeHours = Math.floor(maxAge / 3600)
    console.log('[AUTH_COOKIE_CONFIG] Access token cookie config:', {
      exp: decoded.exp,
      now,
      maxAge,
      maxAgeMinutes,
      maxAgeHours,
      expiresAt: new Date(decoded.exp * 1000).toISOString(),
    })

    // Garantir que maxAge não seja negativo
    if (maxAge <= 0) {
      console.warn('⚠️ Access token já expirado ao criar cookie')
      return {
        ...AUTH_COOKIE_CONFIG,
        maxAge: 60, // 1 minuto como fallback
      }
    }

    return {
      ...AUTH_COOKIE_CONFIG,
      maxAge,
    }
  } catch (error) {
    console.error(
      '❌ Erro ao decodificar access token para configuração de cookie:',
      error
    )
    // Fallback: 10 minutos (duração padrão do access token)
    return {
      ...AUTH_COOKIE_CONFIG,
      maxAge: 10 * 60,
    }
  }
}

/**
 * Cookie do `id_token`. Só serve de `id_token_hint` no logout do Keycloak.
 *
 * A vida é a do refresh token (a sessão), não a do access token: o Keycloak 26
 * aceita hint já expirado, e o cookie precisa continuar no navegador até o
 * Sair, inclusive quando um refresh não devolve `id_token` novo.
 *
 * @param sessionToken - Refresh token da sessão (ou o access token, se não houver)
 */
export function getIdTokenCookieConfig(sessionToken: string) {
  return getRefreshTokenCookieConfig(sessionToken)
}

/**
 * Retorna configuração completa para o cookie de refresh_token,
 * incluindo maxAge calculado a partir da expiração do JWT.
 *
 * @param token - O refresh token JWT
 * @returns Configuração de cookie com maxAge baseado no exp claim
 */
export function getRefreshTokenCookieConfig(token: string) {
  try {
    const decoded = jwtDecode<{ exp: number }>(token)

    // Calcular maxAge em segundos até a expiração
    const now = Math.floor(Date.now() / 1000)
    const maxAge = decoded.exp - now

    // Log detalhado para debug do TTL
    const maxAgeMinutes = Math.floor(maxAge / 60)
    console.log('[AUTH_COOKIE_CONFIG] Refresh token cookie config:', {
      exp: decoded.exp,
      now,
      maxAge,
      maxAgeMinutes,
      expiresAt: new Date(decoded.exp * 1000).toISOString(),
    })

    // Garantir que maxAge não seja negativo
    if (maxAge <= 0) {
      console.warn('⚠️ Refresh token já expirado ao criar cookie')
      return {
        ...AUTH_COOKIE_CONFIG,
        maxAge: 60, // 1 minuto como fallback
      }
    }

    return {
      ...AUTH_COOKIE_CONFIG,
      maxAge,
    }
  } catch (error) {
    console.error(
      '❌ Erro ao decodificar refresh token para configuração de cookie:',
      error
    )
    // Fallback: 30 minutos (duração padrão do refresh token)
    return {
      ...AUTH_COOKIE_CONFIG,
      maxAge: 30 * 60,
    }
  }
}
