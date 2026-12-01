/**
 * Ordem da lista de candidatos da vaga: mais recentes primeiro (padrão) ou
 * pela pontuação do candidato na vaga (ranking), maior primeiro. A nota é
 * calculada pelo app-go-api (`ordenar=pontuacao` em GET /candidaturas).
 */
export type OrdenacaoCandidatos = 'recentes' | 'pontuacao'

/** Ordenação local da tabela (mesmo formato do SortingState do TanStack). */
export type OrdenacaoLocal = { id: string; desc: boolean }[]

/** Padrão da tabela: data de inscrição, mais nova primeiro. */
export const ORDENACAO_LOCAL_POR_DATA: OrdenacaoLocal = [
  { id: 'enrollmentDate', desc: true },
]

/** Lê a ordenação escolhida; qualquer valor desconhecido vira "recentes". */
export function lerOrdenacao(valor: string | null | undefined) {
  return (
    valor === 'pontuacao' ? 'pontuacao' : 'recentes'
  ) satisfies OrdenacaoCandidatos
}

/**
 * Parâmetro `ordenar` repassado ao app-go-api. A pontuação só existe dentro de
 * uma vaga: sem vaga, nada é repassado e a API segue a ordem padrão.
 */
export function parametroOrdenarDaApi(
  valor: string | null | undefined,
  idVaga: string | null | undefined
): 'pontuacao' | undefined {
  return lerOrdenacao(valor) === 'pontuacao' && idVaga ? 'pontuacao' : undefined
}

/**
 * Ordenação local que acompanha a da API: no ranking a página já chega
 * ordenada e nenhuma coluna reordena; por data, a tabela mostra a seta na
 * data de inscrição.
 */
export function ordenacaoLocalPara(
  ordenacao: OrdenacaoCandidatos
): OrdenacaoLocal {
  return ordenacao === 'pontuacao' ? [] : ORDENACAO_LOCAL_POR_DATA
}

/** Id da coluna da nota na tabela de candidatos da vaga. */
export const COLUNA_PONTUACAO = 'pontuacao'

/**
 * Visibilidade das colunas da tabela: a coluna da nota só aparece no ranking,
 * por cima do que estiver guardado (ela não fica no menu Colunas). As outras
 * colunas seguem a escolha do usuário.
 */
export function colunasVisiveisPara(
  ordenacao: OrdenacaoCandidatos,
  visibilidade: Record<string, boolean>
): Record<string, boolean> {
  return { ...visibilidade, [COLUNA_PONTUACAO]: ordenacao === 'pontuacao' }
}

/**
 * Nota total do candidato na vaga, a partir da `pontuacao` que o app-go-api
 * devolve no ranking. Só o total vai para o navegador: o detalhamento por
 * critério (que revelaria, por exemplo, o gênero) fica no servidor.
 */
export function notaTotal(pontuacao: unknown): number | null {
  if (!pontuacao || typeof pontuacao !== 'object') return null
  const total = (pontuacao as { total?: unknown }).total
  return typeof total === 'number' && Number.isFinite(total) ? total : null
}

/** Nota no formato brasileiro, com até duas casas: 4,75 · 6 · 0,5. */
export function formatarNota(nota: number): string {
  return nota.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
}

/**
 * Ordenar por uma coluna sai do ranking: a lista volta a vir por data e a
 * coluna escolhida ordena a página, como antes da pontuação existir.
 */
export function ordenacaoAoOrdenarColuna(
  atual: OrdenacaoCandidatos,
  novaOrdenacaoLocal: OrdenacaoLocal
): OrdenacaoCandidatos {
  return novaOrdenacaoLocal.length > 0 ? 'recentes' : atual
}
