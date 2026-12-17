/**
 * Configuração base para cookies de autenticação.
 * Aplicada consistentemente em todos os pontos: callback, refresh e middleware.
 */

import { sessionCookieMaxAge } from './token-refresh'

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
 * `maxAge` compartilhado pelos três cookies.
 *
 * É o maior tempo que ainda resta entre o access e o refresh gravados agora.
 * Na v2 isso é o refresh (cerca de 1 dia): o access vencido continua no jar
 * para o middleware renovar. Na v1 é o access (cerca de 6 horas): o cookie
 * não morre com o refresh de 30 minutos.
 */
export function getSessionCookieConfig(
  accessToken?: string,
  refreshToken?: string
) {
  return {
    ...AUTH_COOKIE_CONFIG,
    maxAge: sessionCookieMaxAge(accessToken, refreshToken),
  }
}

export const getAccessTokenCookieConfig = getSessionCookieConfig
export const getRefreshTokenCookieConfig = getSessionCookieConfig
export const getIdTokenCookieConfig = getSessionCookieConfig
