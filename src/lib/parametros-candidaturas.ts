import type { CandidatoFilters, CandidatoStatus } from '@/hooks/use-candidatos'
import { parametrosDoFiltroCandidatos } from '@/lib/filtro-candidatos-params'
import { parametroOrdenarDaApi } from '@/lib/ordenacao-candidatos'
import { mapFrontendStatusToBackend } from '@/lib/status-config/empregabilidade'

/**
 * Maior `pageSize` que a API de candidaturas aceita. Acima disso ela não dá
 * erro: volta para o padrão e devolve só a primeira página de 10.
 */
export const PAGE_SIZE_MAXIMO_DA_API = 1000
const PAGE_SIZE_PADRAO_DA_API = 10

/** `perPage` da query string como `pageSize` que a API entende (1 a 1000). */
function pageSizeDaApi(perPage: string | null): number {
  if (!perPage) return PAGE_SIZE_PADRAO_DA_API
  const tamanho = Number(perPage)
  if (!Number.isInteger(tamanho) || tamanho < 1) return PAGE_SIZE_PADRAO_DA_API
  return Math.min(tamanho, PAGE_SIZE_MAXIMO_DA_API)
}

/**
 * Query string que a lista de candidatos manda ao BFF
 * (`/api/empregabilidade/candidaturas`).
 */
export function parametrosDaListaDeCandidatos({
  empregabilidadeId,
  page,
  perPage,
  filters,
}: {
  empregabilidadeId: string
  page: number
  perPage: number
  filters?: CandidatoFilters
}): URLSearchParams {
  const params = new URLSearchParams({
    page: page.toString(),
    perPage: perPage.toString(),
    id_vaga: empregabilidadeId,
  })

  // A API aceita um status só: vai o primeiro.
  if (filters?.status && filters.status.length > 0) {
    params.append('status', filters.status[0])
  }

  if (filters?.search) {
    params.append('search', filters.search)
  }

  if (filters?.etapa_id) {
    params.append('etapa_id', filters.etapa_id)
  }

  for (const [chave, valor] of Object.entries(filters?.candidato ?? {})) {
    params.append(chave, valor)
  }

  if (filters?.ordenar === 'pontuacao') {
    params.append('ordenar', 'pontuacao')
  }

  return params
}

/**
 * Parâmetros que o BFF repassa à API de candidaturas a partir da query string
 * que recebeu da lista de candidatos.
 */
export function parametrosDaApiDeCandidaturas(
  searchParams: URLSearchParams
): Record<string, unknown> {
  const page = searchParams.get('page') ? Number(searchParams.get('page')) : 1
  const perPage = searchParams.get('perPage') || searchParams.get('page_size')
  const status = searchParams.get('status') || undefined
  const idVaga =
    searchParams.get('id_vaga') ||
    searchParams.get('empregabilidadeId') ||
    undefined
  const search = searchParams.get('search') || undefined
  const etapaId = searchParams.get('etapa_id') || undefined

  const params: Record<string, unknown> = {
    page,
    pageSize: pageSizeDaApi(perPage),
  }

  if (status) {
    params.status = mapFrontendStatusToBackend(status as CandidatoStatus)
  }

  if (idVaga) {
    params.vagaId = idVaga
  }

  if (search) {
    params.search = search
  }

  if (etapaId) {
    params.etapa_id = etapaId
  }

  // Ordenação por pontuação (ranking) só faz sentido dentro de uma vaga.
  const ordenar = parametroOrdenarDaApi(searchParams.get('ordenar'), idVaga)
  if (ordenar) {
    params.ordenar = ordenar
  }

  Object.assign(params, parametrosDoFiltroCandidatos(searchParams))

  return params
}
