/**
 * URL do logout do Gov.br.
 *
 * O Gov.br só devolve o navegador para o `post_logout_redirect_uri` se essa
 * URL estiver cadastrada no campo "URL de Log Out" da credencial da
 * Identidade Carioca no Gov.br (INFRAVPIA-322). Enquanto não estiver, numa
 * navegação de primeiro nível o usuário fica em `servicos.acesso.gov.br`.
 * Por isso o "Sair" depende do navegador:
 *
 * - Google Chrome: o logout do Gov.br roda num iframe oculto e o usuário
 *   volta ao login do admin. Com cookies de terceiros bloqueados, o cookie
 *   do Gov.br não vai ao iframe e a sessão de lá continua ativa.
 * - Outros navegadores: bloqueiam cookies de terceiros, então o logout do
 *   Gov.br vai por navegação de topo, depois do Keycloak
 *   (`/api/auth/sso-logout/govbr`). O usuário termina no Gov.br, deslogado.
 *
 * A URL abaixo não inicia o login do portal: é só o alvo cadastrado (ou a
 * cadastrar) no Gov.br. Sem `state`, o callback do portal recusa qualquer
 * `code` que volte por ela (DEV-262).
 */

/**
 * URL de retorno após o logout do Gov.br (`post_logout_redirect_uri`).
 */
export function buildGovbrPostLogoutRedirectUri(): string {
  return `${process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL}/auth?client_id=${process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID}&redirect_uri=${process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_REDIRECT_URI}&response_type=code`
}

/**
 * URL do endpoint de logout do Gov.br, ou `null` quando o Gov.br não está
 * configurado no ambiente.
 */
export function buildGovbrLogoutUrl(): string | null {
  const baseUrl = process.env.NEXT_PUBLIC_GOVBR_BASE_URL?.trim()
  if (!baseUrl) return null

  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}logout?post_logout_redirect_uri=${encodeURIComponent(buildGovbrPostLogoutRedirectUri())}`
}
