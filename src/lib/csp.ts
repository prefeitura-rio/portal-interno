/**
 * Content-Security-Policy das respostas HTML do portal (DEV-1072).
 *
 * O middleware gera um nonce por requisição, grava a política na requisição
 * (o Next lê o nonce dela e o põe em todos os scripts que ele mesmo emite) e na
 * resposta (o navegador a aplica). O nonce chega ao layout pelo cabeçalho
 * `x-nonce`, para scripts inline próprios (ex.: o do tema).
 *
 * `strict-dynamic` faz os scripts carregados por um script com nonce herdarem
 * a confiança (os chunks do Next); as origens e o `'self'` de `script-src` só
 * valem em navegador sem suporte a ele. Markup injetado sem o nonce (`<script>`
 * inline, `onerror=`, `javascript:`) não roda.
 *
 * Origens liberadas, e só elas:
 * - `frame-src`: o logout do Gov.br roda num iframe oculto (`use-logout.ts`).
 *   O `sso.*.acesso.gov.br/logout` responde 302 para `servicos.*.acesso.gov.br`
 *   (ou para o `post_logout_redirect_uri`, o login da Identidade Carioca), e o
 *   `frame-src` vale também para cada redirecionamento do iframe: entram
 *   `*.acesso.gov.br` e a origem do Keycloak (lida do ambiente: staging e
 *   produção diferem);
 * - `img-src` e `connect-src`: o GCS. As imagens (capa de curso, logo de
 *   empresa, banner do MEI) ficam lá, e o navegador envia o arquivo por PUT
 *   direto a uma URL assinada dele (`image-upload.tsx`).
 *
 * O navegador não chama o Keycloak nem o BFF por outra origem: o login e o
 * logout são navegações de topo, e o BFF é a própria origem (`'self'`). Host
 * novo de imagem ou de chamada do navegador precisa entrar aqui, senão o
 * navegador bloqueia e registra a violação no console.
 */

/** Cabeçalho de requisição com o nonce, lido pelo layout (`headers()`). */
export const CSP_NONCE_HEADER = 'x-nonce'

/** Cabeçalho que o Next lê na requisição e o navegador aplica na resposta. */
export const CSP_HEADER = 'Content-Security-Policy'

const GCS_ORIGIN = 'https://storage.googleapis.com'
const GOVBR_DOMAIN = 'acesso.gov.br'
const GOVBR_FRAME_SOURCE = `https://*.${GOVBR_DOMAIN}`

export interface CspOptions {
  /** `next dev`: o React usa `eval` para remontar erros do servidor. */
  readonly development: boolean
  /** `NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL` (Keycloak). */
  readonly identidadeCarioca?: string
  /** `NEXT_PUBLIC_GOVBR_BASE_URL`. */
  readonly govbr?: string
}

/**
 * Nonce: 128 bits aleatórios em base64, um por requisição. Só a Web API
 * (`crypto`, `btoa`), porque o middleware roda no runtime edge.
 */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Origem (`https://host`) de uma URL do ambiente; `null` se vazia ou inválida. */
export function originOf(url: string | undefined): string | null {
  const trimmed = url?.trim()
  if (!trimmed) return null
  try {
    const { origin } = new URL(trimmed)
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}

/** Opções lidas do ambiente (acesso literal: o Next só embute assim no edge). */
export function readCspOptions(): CspOptions {
  return {
    development: process.env.NODE_ENV === 'development',
    identidadeCarioca: process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL,
    govbr: process.env.NEXT_PUBLIC_GOVBR_BASE_URL,
  }
}

/** Remove origens repetidas ou ausentes, mantendo a ordem. */
function unique(sources: ReadonlyArray<string | null>): string[] {
  return [
    ...new Set(sources.filter((source): source is string => source !== null)),
  ]
}

export function buildContentSecurityPolicy(
  nonce: string,
  options: CspOptions = readCspOptions()
): string {
  const govbrOrigin = originOf(options.govbr)
  const frameOrigins = unique([
    GOVBR_FRAME_SOURCE,
    // O Gov.br de outro domínio (ex.: um SSO de teste) não cai no curinga
    govbrOrigin?.endsWith(`.${GOVBR_DOMAIN}`) ? null : govbrOrigin,
    originOf(options.identidadeCarioca),
  ])

  const directives: ReadonlyArray<readonly [string, readonly string[]]> = [
    ['default-src', ["'self'"]],
    [
      'script-src',
      [
        "'self'",
        `'nonce-${nonce}'`,
        "'strict-dynamic'",
        ...(options.development ? ["'unsafe-eval'"] : []),
      ],
    ],
    // Os componentes (Radix, sonner, TipTap) usam `style` inline e criam
    // `<style>` sem nonce; o risco que a política fecha é o de script.
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'blob:', 'data:', GCS_ORIGIN]],
    ['font-src', ["'self'", 'data:']],
    [
      'connect-src',
      ["'self'", GCS_ORIGIN, ...(options.development ? ['ws:', 'wss:'] : [])],
    ],
    ['frame-src', ["'self'", ...frameOrigins]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'self'"]],
  ]

  return directives
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ')
}
