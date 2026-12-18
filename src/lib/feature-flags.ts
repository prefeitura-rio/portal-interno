/**
 * Feature flags de runtime, lidas só no servidor (DEV-644).
 *
 * Diferente de `NEXT_PUBLIC_FEATURE_FLAG` (embutida no bundle no `next build`),
 * estas variáveis vêm do Secret do pod (Infisical, com auto-reload) e são lidas
 * de `process.env` a cada requisição: trocar o valor no Infisical surte efeito
 * no reinício dos pods, sem novo build nem deploy.
 *
 * Regras:
 * - Seguras por padrão: só o valor exato `'true'` liga; ausente, vazio ou
 *   qualquer outro valor (`'false'`, `'TRUE'`, `'1'`) deixa desligado.
 * - Só em código de servidor (Route Handler, Server Component, layout), sempre
 *   em renderização dinâmica (`export const dynamic = 'force-dynamic'` no
 *   segmento ou `await connection()` antes de ler). Nunca
 *   importe este módulo em componente client: lá `process.env.FEATURE_*` não
 *   existe. O valor chega ao client como prop ou contexto vindo do servidor
 *   (`FeatureFlagsProvider`).
 */

/**
 * Dashboard de Capacitações: menu, página `/gorio/courses/dashboard` e BFF
 * `/api/courses/dashboard`. Somada ao RBAC de `COURSES_DASHBOARD_ROLES`, nunca
 * no lugar dele. Variável `FEATURE_COURSES_DASHBOARD` (`'true'` em staging,
 * `'false'` em produção até a homologação da Casa Civil).
 */
export function isCoursesDashboardEnabled(): boolean {
  return process.env.FEATURE_COURSES_DASHBOARD === 'true'
}

/**
 * CadMicro (consulta de cadastro de equipamentos para a SEOP): menu, páginas
 * `/cadmicro` e `/cadmicro/{cpf}` e BFF `/api/cadmicro/*`. Somada ao RBAC de
 * `CADMICRO_ROLES`, nunca no lugar dele. Variável `FEATURE_CADMICRO` (`'true'`
 * em staging, `'false'` em produção até a liberação).
 */
export function isCadmicroEnabled(): boolean {
  return process.env.FEATURE_CADMICRO === 'true'
}

/**
 * Dados fictícios do CadMicro para demo com a SEOP. Quando ligada, o BFF
 * (`/api/cadmicro/*`) devolve fixtures em vez de chamar o RMI/GCS. Somada a
 * `FEATURE_CADMICRO` (o módulo precisa estar ligado). Variável
 * `CADMICRO_MOCK_DATA` (`'true'` só em local/staging de demonstração; nunca em
 * produção).
 */
export function isCadmicroMockEnabled(): boolean {
  return process.env.CADMICRO_MOCK_DATA === 'true'
}

const COURSES_DASHBOARD_PATH = '/gorio/courses/dashboard'
const CADMICRO_PATH = '/cadmicro'

/**
 * Página que a flag de runtime desliga agora: o middleware responde 404 a ela
 * (depois do RBAC), antes de qualquer renderização, para o status ser 404 de
 * fato. Hoje: a Dashboard de Capacitações e o CadMicro, com as subrotas deles
 * (`/cadmicroX` não conta).
 */
export function isPageDisabledByFeatureFlag(pathname: string): boolean {
  const isCoursesDashboard =
    pathname === COURSES_DASHBOARD_PATH ||
    pathname.startsWith(`${COURSES_DASHBOARD_PATH}/`)
  const isCadmicro =
    pathname === CADMICRO_PATH || pathname.startsWith(`${CADMICRO_PATH}/`)
  return (
    (isCoursesDashboard && !isCoursesDashboardEnabled()) ||
    (isCadmicro && !isCadmicroEnabled())
  )
}

/** Flags que o servidor repassa à UI (menu lateral). */
export interface RuntimeFeatureFlags {
  coursesDashboard: boolean
  cadmicro: boolean
}

/** As flags de runtime atuais, para injetar no client a partir do servidor. */
export function getRuntimeFeatureFlags(): RuntimeFeatureFlags {
  return {
    coursesDashboard: isCoursesDashboardEnabled(),
    cadmicro: isCadmicroEnabled(),
  }
}
