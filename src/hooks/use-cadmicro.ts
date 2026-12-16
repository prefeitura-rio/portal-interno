'use client'

import {
  MENSAGEM_ERRO_GENERICO,
  MENSAGEM_SEM_CONEXAO,
  mensagemDeErroDaConsulta,
} from '@/lib/cadmicro-format'
import {
  normalizeSerialNumber,
  parseCpf,
  parseSerialNumber,
  shouldRetryCadmicroQuery,
} from '@/lib/cadmicro-params'
import type { CadmicroPessoa, CadmicroSerie } from '@/types/cadmicro'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'

/**
 * As URLs de arquivo vêm assinadas por 15 minutos. O `staleTime` (e o `gcTime`,
 * para o cache não sobreviver à assinatura) fica abaixo disso: "Ver mais" abre
 * o detalhe a partir do cache da mesma consulta, sem nova chamada, e o cache
 * nunca devolve uma URL já vencida.
 */
const PESSOA_STALE_TIME_MS = 10 * 60 * 1000
const SERIE_STALE_TIME_MS = 60 * 1000

/** Intervalo mínimo entre duas renovações das URLs assinadas. */
const RENOVACAO_INTERVALO_MS = 60 * 1000

interface CadmicroFetchError extends Error {
  status: number | null
}

export const cadmicroKeys = {
  all: ['cadmicro'] as const,
  pessoa: (cpf: string) => [...cadmicroKeys.all, 'pessoa', cpf] as const,
  // O RMI compara pela forma normalizada: "ab-123" e "AB123" são a mesma consulta
  serie: (serial: string) =>
    [...cadmicroKeys.all, 'serie', normalizeSerialNumber(serial)] as const,
}

function fetchError(
  message: string,
  status: number | null
): CadmicroFetchError {
  const error = new Error(message) as CadmicroFetchError
  error.status = status
  return error
}

/** Status HTTP da falha; `null` para erro de rede. */
export function getCadmicroErrorStatus(error: unknown): number | null {
  if (error && typeof error === 'object' && 'status' in error) {
    const status = (error as CadmicroFetchError).status
    return typeof status === 'number' ? status : null
  }
  return null
}

export function getCadmicroErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : MENSAGEM_ERRO_GENERICO
}

async function fetchCadmicro<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { signal, cache: 'no-store' })
  } catch (error) {
    // Consulta cancelada pela troca de tela: não é falha de rede
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error
    throw fetchError(MENSAGEM_SEM_CONEXAO, null)
  }

  const body: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const bodyError =
      body && typeof body === 'object' && 'error' in body
        ? (body as { error: unknown }).error
        : undefined
    throw fetchError(
      mensagemDeErroDaConsulta(response.status, bodyError),
      response.status
    )
  }

  return body as T
}

function retryCadmicro(failureCount: number, error: unknown): boolean {
  return shouldRetryCadmicroQuery(failureCount, getCadmicroErrorStatus(error))
}

/**
 * Pessoa e equipamentos de um CPF. Só consulta com CPF completo e válido (com
 * ou sem máscara); sem isso a consulta fica parada, sem chamar a API.
 */
export function useCadmicroPessoa(cpf: string | null | undefined) {
  const digits = parseCpf(cpf)

  const query = useQuery({
    queryKey: cadmicroKeys.pessoa(digits ?? ''),
    queryFn: ({ signal }) =>
      fetchCadmicro<CadmicroPessoa>(
        `/api/cadmicro/pessoas/${encodeURIComponent(digits ?? '')}`,
        signal
      ),
    enabled: digits !== null,
    staleTime: PESSOA_STALE_TIME_MS,
    gcTime: PESSOA_STALE_TIME_MS,
    retry: retryCadmicro,
  })

  const { refetch } = query
  const ultimaRenovacao = useRef(0)

  /**
   * Refaz a consulta para renovar as URLs assinadas (uma imagem deu erro de
   * carga, em geral porque a assinatura venceu com a página aberta). Cada
   * consulta é uma leitura na auditoria do RMI e um GCS que recusa sempre faria
   * um laço: no máximo uma renovação por minuto.
   */
  const renovarArquivos = useCallback(() => {
    const agora = Date.now()
    if (agora - ultimaRenovacao.current < RENOVACAO_INTERVALO_MS) return
    ultimaRenovacao.current = agora
    void refetch()
  }, [refetch])

  return { ...query, cpfValido: digits !== null, renovarArquivos }
}

/**
 * Cadastros de um nº de série. Só consulta com um número válido (4 a 40
 * caracteres: letras, dígitos e hífen); sem isso fica parada.
 */
export function useCadmicroSerie(serial: string | null | undefined) {
  const valid = parseSerialNumber(serial)

  return useQuery({
    queryKey: cadmicroKeys.serie(valid ?? ''),
    queryFn: ({ signal }) =>
      fetchCadmicro<CadmicroSerie>(
        `/api/cadmicro/equipamentos?serie=${encodeURIComponent(valid ?? '')}`,
        signal
      ),
    enabled: valid !== null,
    staleTime: SERIE_STALE_TIME_MS,
    retry: retryCadmicro,
  })
}
