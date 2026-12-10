/**
 * Exportação das candidaturas de uma vaga.
 *
 * A API de candidaturas entrega, no máximo, `PAGE_SIZE_MAXIMO_DA_API` por
 * página: acima disso ela não dá erro, volta para 10 e a planilha sairia só com
 * as 10 candidaturas mais recentes. Por isso a lista inteira é montada página a
 * página, e a planilha só sai quando tem todas as linhas que a API disse ter.
 */

/** Candidaturas pedidas por página na exportação (o teto da API é 1000). */
export const CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO = 500

export interface PaginaDeCandidaturas<T> {
  candidatos: T[]
  pagination: { total: number; totalPages: number }
}

interface PaginacaoDoBff {
  total?: number | null
  totalPages?: number | null
}

function inteiroPositivo(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0
    ? valor
    : undefined
}

/**
 * Página de candidaturas no formato que a exportação lê. Sem a paginação da
 * API, a página vale como a lista inteira.
 */
export function paginaDeCandidaturas<T>(
  candidatos: T[],
  pagination?: PaginacaoDoBff | null
): PaginaDeCandidaturas<T> {
  return {
    candidatos,
    pagination: {
      total: inteiroPositivo(pagination?.total) ?? candidatos.length,
      totalPages: inteiroPositivo(pagination?.totalPages) ?? 1,
    },
  }
}

/**
 * Busca todas as páginas e junta as candidaturas, sem repetir nenhuma. Falha em
 * vez de devolver a lista parcial: uma planilha com menos linhas que o total da
 * vaga não pode sair como se estivesse completa.
 */
export async function buscarTodasAsCandidaturas<T extends { id: string }>(
  buscarPagina: (
    page: number,
    perPage: number
  ) => Promise<PaginaDeCandidaturas<T>>
): Promise<{ candidatos: T[]; total: number }> {
  const porId = new Map<string, T>()
  const juntar = (candidatos: T[]) => {
    for (const candidato of candidatos) porId.set(candidato.id, candidato)
  }

  const primeira = await buscarPagina(1, CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO)
  const { total, totalPages } = primeira.pagination
  juntar(primeira.candidatos)

  for (let page = 2; page <= totalPages; page++) {
    const { candidatos } = await buscarPagina(
      page,
      CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO
    )
    // Página vazia antes do fim: a API não tem mais o que entregar.
    if (candidatos.length === 0) break
    juntar(candidatos)
  }

  if (porId.size < total) {
    throw new Error(
      `A planilha teria só ${porId.size} de ${total} candidaturas. Tente exportar de novo.`
    )
  }

  return { candidatos: [...porId.values()], total }
}
