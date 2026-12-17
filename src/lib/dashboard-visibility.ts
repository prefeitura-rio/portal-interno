import type { RuntimeFeatureFlags } from '@/lib/feature-flags'
import { getAllowedRoles } from '@/lib/route-permissions'
import { hasCadmicroAccess } from '@/types/heimdall-roles'

/**
 * Quem vê o "Dashboard" no menu e para onde a home leva quem só tem CadMicro.
 *
 * Funções puras, sem React nem ícones: o middleware importa este módulo, e o
 * `menu-list.ts` puxa o `lucide-react`.
 */

export const DASHBOARD_HREF = '/'
export const CADMICRO_HREF = '/cadmicro'

/**
 * Papéis que só dão acesso ao CadMicro e à Minha conta. Quem tem só esses não
 * vê o "Dashboard" no menu (sidebar e menu do avatar). `admin` e `superadmin`
 * também estão em `CADMICRO_ROLES`, mas veem tudo e não entram aqui.
 */
const CADMICRO_ONLY_ROLES: readonly string[] = [
  'cadmicro:admin',
  'cadmicro:editor',
]

/**
 * Papéis para os quais o menu mostra o "Dashboard": os da regra da rota `/`,
 * menos `CADMICRO_ONLY_ROLES`.
 *
 * Só o menu e a home mudam. A rota `/` continua aberta a `cadmicro:*`: o login
 * sempre termina em `/` e, sem o papel na regra, o agente cairia em
 * `/unauthorized`. Em vez disso o middleware redireciona esse perfil para o
 * CadMicro (`getCadmicroHomeRedirect`). A lista é derivada da regra da rota,
 * como a de "Minha conta" (DEV-1074): uma lista própria já ficou para trás
 * uma vez. Sem regra para `/`, ninguém vê o item.
 */
export function getDashboardMenuRoles(): string[] {
  return (getAllowedRoles(DASHBOARD_HREF) ?? []).filter(
    role => !CADMICRO_ONLY_ROLES.includes(role)
  )
}

/**
 * O menu mostra o "Dashboard" a este usuário? A sidebar e o menu do avatar
 * usam esta mesma regra. Falso para quem só tem papéis do CadMicro, para quem
 * não tem papéis e para papéis que a rota `/` não conhece.
 * @param roles - Papéis do usuário no Heimdall
 */
export function hasDashboardInMenu(
  roles: readonly string[] | null | undefined
): boolean {
  if (!roles || roles.length === 0) return false

  const dashboardRoles = getDashboardMenuRoles()
  return roles.some(role => dashboardRoles.includes(role))
}

/**
 * Para onde a home (`/`) leva quem só tem papéis do CadMicro: direto para a
 * consulta, já que o menu não mostra o Dashboard a esse perfil.
 *
 * `null` quando a home abre normal: flag do CadMicro desligada (o módulo dá
 * 404, não há para onde ir), sem papéis, ou usuário que vê o Dashboard
 * (admin, superadmin ou papel de outro módulo, mesmo somado a `cadmicro:*`).
 * @param roles - Papéis do usuário no Heimdall
 * @param featureFlags - Flags de runtime vindas do servidor
 */
export function getCadmicroHomeRedirect(
  roles: string[] | null | undefined,
  featureFlags: Pick<RuntimeFeatureFlags, 'cadmicro'>
): string | null {
  if (!featureFlags.cadmicro) return null
  if (!roles || roles.length === 0) return null
  if (hasDashboardInMenu(roles)) return null

  return hasCadmicroAccess(roles) ? CADMICRO_HREF : null
}
