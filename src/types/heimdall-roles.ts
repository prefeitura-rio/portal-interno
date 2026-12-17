/**
 * Heimdall RBAC Role Types
 *
 * These roles are fetched from the Heimdall API and control access to different parts of the application.
 */

/**
 * Roles that grant access to the "Emprego e trabalho" module (oportunidades-mei, empregabilidade)
 */
export const EMPREGO_TRABALHO_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:empregabilidade:admin',
  'go:empregabilidade:editor_sem_curadoria',
  'go:empregabilidade:editor_com_curadoria',
] as const

export type EmpregoTrabalhoRole = (typeof EMPREGO_TRABALHO_ROLES)[number]

/**
 * Roles that grant access to the "Cursos" (Capacitação) module
 */
export const COURSES_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:cursos:casa_civil', // Casa Civil curadoria
  'go:cursos:editor', // Editor de cursos (secretaria)
] as const

export type CoursesRole = (typeof COURSES_ROLES)[number]

/**
 * Roles that see the Capacitação dashboard (DEV-100): Casa Civil and the
 * platform admins (`admin` is the role of the Heimdall group
 * `heimdall_admins`; `superadmin` has access to everything). They get the
 * global consolidated view, without the secretaria filter. go:admin and
 * go:cursos:editor do not see it.
 */
export const COURSES_DASHBOARD_ROLES = [
  'admin',
  'superadmin',
  'go:cursos:casa_civil',
] as const

/**
 * Roles of the Casa Civil curation of courses (DEV-125): approve and publish
 * courses. The same set as `hasCasaCivilAccess`, which shows those buttons in
 * the UI; go:cursos:editor is not here.
 */
export const COURSES_CASA_CIVIL_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:cursos:casa_civil',
] as const

/**
 * Roles that grant access to the "Serviços municipais" module.
 */
export const BUSCA_SERVICES_ROLES = [
  'admin',
  'superadmin',
  'busca:services:admin',
  'busca:services:editor',
] as const

/**
 * Roles that approve services (DEV-125): publish, unpublish, send to edition
 * and roll back. The same set as `isBuscaServicesAdmin`, which shows those
 * buttons in the UI; busca:services:editor is not here.
 */
export const BUSCA_SERVICES_ADMIN_ROLES = [
  'admin',
  'superadmin',
  'busca:services:admin',
] as const

/**
 * Roles that grant access to the "Banco de currículos" module.
 * Both module roles only read the base. Associating a candidate to vagas also
 * needs an Emprego e trabalho role (or a total admin role).
 */
export const CURRICULOS_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:curriculos:admin', // Admin do banco de currículos
  'go:curriculos:editor', // Editor do banco de currículos
] as const

export type CurriculosRole = (typeof CURRICULOS_ROLES)[number]

/**
 * Roles that grant access to the "CadMicro" module (consulta de cadastro de
 * equipamentos para a fiscalização da SEOP). Read only. The two cadmicro roles
 * are equivalent for now. go:admin is deliberately not here.
 */
export const CADMICRO_ROLES = [
  'admin',
  'superadmin',
  'cadmicro:admin', // Admin do CadMicro
  'cadmicro:editor', // Editor do CadMicro
] as const

export type CadmicroRole = (typeof CADMICRO_ROLES)[number]

/**
 * Available roles in the Heimdall system
 */
export type HeimdallRole =
  | 'admin' // Full system admin - access to everything
  | 'superadmin' // Super admin - access to everything
  | 'busca:services:admin' // Admin for Busca services module
  | 'busca:services:editor' // Editor for Busca services module
  | 'go:admin' // Admin for GO Rio module only
  | 'go:cursos:casa_civil' // Casa Civil curation for courses
  | 'go:cursos:editor' // Editor de cursos (secretaria)
  | 'go:empregabilidade:admin' // Admin for Emprego e trabalho only
  | 'go:empregabilidade:editor_sem_curadoria' // Editor (sem curadoria) - Emprego e trabalho only
  | 'go:empregabilidade:editor_com_curadoria' // Editor (com curadoria) - Emprego e trabalho only
  | 'go:curriculos:admin' // Admin for Banco de currículos only
  | 'go:curriculos:editor' // Editor for Banco de currículos only
  | 'cadmicro:admin' // Admin for CadMicro only
  | 'cadmicro:editor' // Editor for CadMicro only

/**
 * User information from Heimdall API
 * This matches the UserResponse model from the API
 */
export interface HeimdallUser {
  id: number
  cpf: string
  display_name?: string
  groups?: string[]
  roles?: string[]
}

/**
 * Check if a role string is a valid Heimdall role
 */
export function isHeimdallRole(role: string): role is HeimdallRole {
  return [
    'admin',
    'superadmin',
    'busca:services:admin',
    'busca:services:editor',
    'go:admin',
    'go:cursos:casa_civil',
    'go:cursos:editor',
    'go:empregabilidade:admin',
    'go:empregabilidade:editor_sem_curadoria',
    'go:empregabilidade:editor_com_curadoria',
    'go:curriculos:admin',
    'go:curriculos:editor',
    'cadmicro:admin',
    'cadmicro:editor',
  ].includes(role)
}

/**
 * Filter and validate roles from the API response
 */
export function filterValidRoles(roles: string[] | undefined): HeimdallRole[] {
  if (!roles) return []
  return roles.filter(isHeimdallRole)
}

/**
 * Check if user has access to the CadMicro module (admin, superadmin,
 * cadmicro:admin or cadmicro:editor)
 */
export function hasCadmicroAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return CADMICRO_ROLES.some(role => roles.includes(role))
}

/**
 * Check if user has admin privileges (admin or superadmin)
 */
export function hasAdminPrivileges(roles: string[] | undefined): boolean {
  if (!roles) return false
  return roles.includes('admin') || roles.includes('superadmin')
}

/**
 * Check if user has access to GO Rio module (Capacitação + Emprego e trabalho)
 * Admin, superadmin, go:admin only (not the empregabilidade-only roles)
 */
export function hasGoRioAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return hasAdminPrivileges(roles) || roles.includes('go:admin')
}

/**
 * Check if user has access to the "Emprego e trabalho" module
 * (oportunidades-mei, empregabilidade). Includes admin, superadmin, go:admin and the 3 empregabilidade roles.
 */
export function hasEmpregoTrabalhoAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return EMPREGO_TRABALHO_ROLES.some(role => roles.includes(role))
}

/**
 * Check if user has ONLY access to Emprego e trabalho (one of the 3 empregabilidade roles)
 * and not admin/superadmin/go:admin. Used to hide other modules (Capacitação, Serviços) from menu.
 */
export function isOnlyEmpregoTrabalhoUser(
  roles: string[] | undefined
): boolean {
  if (!roles) return false
  const empregabilidadeOnlyRoles = [
    'go:empregabilidade:admin',
    'go:empregabilidade:editor_sem_curadoria',
    'go:empregabilidade:editor_com_curadoria',
  ] as const
  const hasEmpregabilidadeRole = empregabilidadeOnlyRoles.some(role =>
    roles.includes(role)
  )
  const hasFullAccess = hasAdminPrivileges(roles) || roles.includes('go:admin')
  return hasEmpregabilidadeRole && !hasFullAccess
}

/**
 * Statuses of a vaga that editor_com_curadoria can neither delete nor edit
 * (the UI shows it read-only): only em_edicao and em_aprovacao are open to it.
 */
export const VAGA_STATUSES_CLOSED_TO_EDITOR_COM_CURADORIA = [
  'publicado_ativo',
  'publicado_expirado',
  'vaga_congelada',
  'vaga_descontinuada',
] as const

/**
 * Roles that publish, pause (freeze), resume (unfreeze/reactivate) and close
 * (discontinue) a vaga without curation (DEV-126). Roles add up: a user with
 * go:empregabilidade:editor_com_curadoria and one of these has no curation
 * restriction.
 */
export const EMPREGABILIDADE_VAGA_PUBLISH_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:empregabilidade:admin',
  'go:empregabilidade:editor_sem_curadoria',
] as const

/**
 * Roles that approve a candidatura (final hiring decision).
 * editor_sem_curadoria approves within their secretaria, one candidate or
 * in bulk. editor_com_curadoria alone cannot; a role from this list
 * alongside curadoria prevails.
 */
export const EMPREGABILIDADE_APPROVE_CANDIDATURA_ROLES = [
  'admin',
  'superadmin',
  'go:admin',
  'go:empregabilidade:admin',
  'go:empregabilidade:editor_sem_curadoria',
] as const

/**
 * True when the curation restrictions of go:empregabilidade:editor_com_curadoria
 * apply: the user has that role and none of `EMPREGABILIDADE_VAGA_PUBLISH_ROLES`
 * (DEV-126: the role that grants more prevails).
 */
export function hasEditorComCuradoriaRestrictions(
  roles: string[] | undefined
): boolean {
  if (!roles) return false
  return (
    roles.includes('go:empregabilidade:editor_com_curadoria') &&
    !EMPREGABILIDADE_VAGA_PUBLISH_ROLES.some(role => roles.includes(role))
  )
}

/**
 * Can publish vaga as "publicado_ativo".
 * editor_com_curadoria alone cannot; can only create/edit draft and send to
 * approval. The same list as the API rule of `vagas/[id]/publish` (DEV-126).
 */
export function canPublishVagaAsAtivo(roles: string[] | undefined): boolean {
  if (!roles) return false
  return EMPREGABILIDADE_VAGA_PUBLISH_ROLES.some(role => roles.includes(role))
}

/**
 * Can freeze (pausar), unfreeze/reactivate (retomar) or discontinue (encerrar)
 * vaga. editor_com_curadoria alone cannot. The same list as the API rule of
 * those routes (DEV-126).
 */
export function canFreezeOrDiscontinueVaga(
  roles: string[] | undefined
): boolean {
  if (!roles) return false
  return EMPREGABILIDADE_VAGA_PUBLISH_ROLES.some(role => roles.includes(role))
}

/**
 * Can create/edit empresas within the empregabilidade module.
 */
export function canManageEmpresasInEmpregabilidade(
  roles: string[] | undefined
): boolean {
  if (!roles) return false
  const EMPRESA_ROLES = [
    'admin',
    'superadmin',
    'go:admin',
    'go:empregabilidade:admin',
    'go:empregabilidade:editor_sem_curadoria',
    'go:empregabilidade:editor_com_curadoria',
  ]
  return roles.some(r => EMPRESA_ROLES.includes(r))
}

/**
 * Can delete a vaga with the given status.
 * editor_com_curadoria can only delete when status is em_edicao or em_aprovacao.
 */
export function canDeleteVagaWithStatus(
  roles: string[] | undefined,
  status: string
): boolean {
  if (!roles) return false
  if (!hasEditorComCuradoriaRestrictions(roles)) return true
  return !(
    VAGA_STATUSES_CLOSED_TO_EDITOR_COM_CURADORIA as readonly string[]
  ).includes(status)
}

/**
 * Check if user has access to Busca services module
 */
export function hasBuscaServicesAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return (
    hasAdminPrivileges(roles) ||
    roles.includes('busca:services:admin') ||
    roles.includes('busca:services:editor')
  )
}

/**
 * Check if user can edit in Busca services module
 */
export function canEditBuscaServices(roles: string[] | undefined): boolean {
  if (!roles) return false
  return (
    hasAdminPrivileges(roles) ||
    roles.includes('busca:services:admin') ||
    roles.includes('busca:services:editor')
  )
}

/**
 * Check if user is admin of Busca services module
 */
export function isBuscaServicesAdmin(roles: string[] | undefined): boolean {
  if (!roles) return false
  return hasAdminPrivileges(roles) || roles.includes('busca:services:admin')
}

/**
 * Check if user can edit in GO Rio module
 * Admin, superadmin, and go:admin can edit
 */
export function canEditGoRio(roles: string[] | undefined): boolean {
  if (!roles) return false
  return hasAdminPrivileges(roles) || roles.includes('go:admin')
}

/**
 * Check if user is admin of GO Rio module
 */
export function isGoRioAdmin(roles: string[] | undefined): boolean {
  if (!roles) return false
  return hasAdminPrivileges(roles) || roles.includes('go:admin')
}

/**
 * Check if user has access to Casa Civil curation (courses approval/review).
 * Curadoria-level access: can approve, publish, reject, agree-with-deletion.
 */
export function hasCasaCivilAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return (
    hasAdminPrivileges(roles) ||
    roles.includes('go:admin') ||
    roles.includes('go:cursos:casa_civil')
  )
}

/**
 * Access to the Cursos module as an editor or above.
 * Includes admin/superadmin/go:admin, Casa Civil and the new go:cursos:editor.
 */
export function hasCursosEditorAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return hasCasaCivilAccess(roles) || roles.includes('go:cursos:editor')
}

/** Can approve/reject courses in review (Casa Civil curation). */
export function canApproveCourses(roles: string[] | undefined): boolean {
  return hasCasaCivilAccess(roles)
}

/** Can publish courses directly. */
export function canPublishCourses(roles: string[] | undefined): boolean {
  return hasCasaCivilAccess(roles)
}

/** Can perform the final course deletion (after pending_deletion). */
export function canFinalDeleteCourse(roles: string[] | undefined): boolean {
  return hasCasaCivilAccess(roles)
}

/** Can create/edit/duplicate/save-draft/send-to-review/request-changes/request-deletion. */
export function canEditCourses(roles: string[] | undefined): boolean {
  return hasCursosEditorAccess(roles)
}

/** Can delete own draft (status=draft). Editor can. */
export function canDeleteOwnDraft(roles: string[] | undefined): boolean {
  return hasCursosEditorAccess(roles)
}

/** Can manage enrollments (approve/reject/complete). */
export function canManageEnrollments(roles: string[] | undefined): boolean {
  return hasCursosEditorAccess(roles)
}

/**
 * Can approve a candidatura (final hiring decision).
 * editor_sem_curadoria approves within their secretaria.
 * editor_com_curadoria alone cannot.
 */
export function canApproveCandidatura(roles: string[] | undefined): boolean {
  if (!roles) return false
  return EMPREGABILIDADE_APPROVE_CANDIDATURA_ROLES.some(role =>
    roles.includes(role)
  )
}

/**
 * Roles that bypass CPF-secretaria filtering in GO Rio forms.
 * Restricted roles: go:cursos:editor, go:empregabilidade:editor_com_curadoria,
 * go:empregabilidade:editor_sem_curadoria.
 */
export function shouldBypassSecretariaFilter(
  roles: string[] | undefined
): boolean {
  if (!roles) return false
  return (
    hasAdminPrivileges(roles) ||
    roles.includes('go:admin') ||
    roles.includes('go:cursos:casa_civil') ||
    roles.includes('go:empregabilidade:admin')
  )
}
