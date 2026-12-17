/**
 * CadMicro: política de cache das consultas no navegador (TanStack Query).
 *
 * O dado é pessoal e vem por usuário: o cache fica só na memória da aba (nada
 * de `localStorage`, nada de cache de servidor) e cada consulta ao RMI é uma
 * leitura na auditoria. Por isso o cache serve para não repetir a chamada sem
 * necessidade, nunca para esconder dado velho: os tempos abaixo são curtos.
 *
 * Módulo puro: sem React e sem rede.
 */

/** Validade da URL assinada de um arquivo (a mesma de `cadmicro-files.ts`). */
const ASSINATURA_TTL_MS = 15 * 60 * 1000

/**
 * Pessoa e equipamentos: o detalhe abre do cache da busca ("Ver mais") e o
 * resultado é reaproveitado ao voltar. Fica abaixo da validade das URLs
 * assinadas que vêm junto: o cache nunca entrega uma URL já vencida como nova.
 */
export const PESSOA_STALE_TIME_MS = 10 * 60 * 1000

/** Nº de série: um cadastro duplicado novo aparece em até esse tempo. */
export const SERIE_STALE_TIME_MS = 2 * 60 * 1000

/**
 * Imagem que não carrega só pede URLs novas se os dados já têm essa idade:
 * a assinatura vence aos 15 min, e a margem cobre o relógio e a rede. Antes
 * disso a falha não é vencimento (objeto ausente, GCS recusando, rede ruim):
 * repetir a consulta só geraria outra leitura na auditoria, sem resolver.
 */
export const ARQUIVOS_RENOVAR_APOS_MS = ASSINATURA_TTL_MS - 3 * 60 * 1000

/** Intervalo mínimo entre duas renovações, mesmo com a consulta falhando. */
export const RENOVACAO_INTERVALO_MS = 60 * 1000

/**
 * Decide se vale refazer a consulta da pessoa para renovar as URLs assinadas.
 * `dataUpdatedAt` é o instante (ms) em que os dados foram buscados; 0 ou
 * ausente significa que não há dado, e então não há o que renovar.
 */
export function devePedirNovasUrls({
  dataUpdatedAt,
  ultimaRenovacao,
  agora,
}: {
  dataUpdatedAt: number | undefined
  ultimaRenovacao: number
  agora: number
}): boolean {
  if (!dataUpdatedAt || dataUpdatedAt <= 0) return false
  if (agora - ultimaRenovacao < RENOVACAO_INTERVALO_MS) return false
  return agora - dataUpdatedAt >= ARQUIVOS_RENOVAR_APOS_MS
}
