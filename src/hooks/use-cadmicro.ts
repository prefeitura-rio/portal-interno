'use client'

import {
  PESSOA_STALE_TIME_MS,
  SERIE_STALE_TIME_MS,
  devePedirNovasUrls,
} from '@/lib/cadmicro-cache'
import {
  MENSAGEM_ERRO_GENERICO,
  MENSAGEM_PESSOA_NAO_ENCONTRADA,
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
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'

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
 * Pessoa com equipamentos, ou `null` quando o CPF não tem equipamento ativo
 * (404 do BFF). O 404 é uma resposta válida, não uma falha: como dado ele fica
 * em cache e voltar à tela não repete a consulta (uma consulta com erro nunca
 * é "fresca" para o TanStack Query). O 404 da flag desligada, que tem outra
 * mensagem, continua sendo erro.
 */
async function fetchPessoa(
  cpf: string,
  signal: AbortSignal
): Promise<CadmicroPessoa | null> {
  try {
    return await fetchCadmicro<CadmicroPessoa>(
      `/api/cadmicro/pessoas/${encodeURIComponent(cpf)}`,
      signal
    )
  } catch (error) {
    if (
      getCadmicroErrorStatus(error) === 404 &&
      getCadmicroErrorMessage(error) === MENSAGEM_PESSOA_NAO_ENCONTRADA
    ) {
      return null
    }
    throw error
  }
}

/**
 * Opções da consulta por CPF, compartilhadas por quem lê (`useQuery`) e por
 * quem precisa buscar fora de um componente (`queryClient.fetchQuery`), para
 * a chave e os tempos terem uma só definição. Com um CPF que não seja completo
 * e válido a consulta fica parada (`skipToken`), sem chamar a API.
 *
 * `gcTime` igual ao `staleTime`: o dado traz URLs assinadas por 15 min, e o
 * cache não pode guardá-lo (sem ninguém usando) além do que vale.
 */
export function pessoaQueryOptions(cpf: string | null | undefined) {
  const digits = parseCpf(cpf)
  return queryOptions({
    queryKey: cadmicroKeys.pessoa(digits ?? ''),
    queryFn: digits ? ({ signal }) => fetchPessoa(digits, signal) : skipToken,
    staleTime: PESSOA_STALE_TIME_MS,
    gcTime: PESSOA_STALE_TIME_MS,
    retry: retryCadmicro,
  })
}

/**
 * Opções da consulta por nº de série (4 a 40 caracteres: letras, dígitos e
 * hífen). A chave usa a forma normalizada, a mesma do RMI: "ab-123" e "AB123"
 * são uma consulta só. Sem número válido a consulta fica parada.
 */
export function serieQueryOptions(serial: string | null | undefined) {
  const valid = parseSerialNumber(serial)
  return queryOptions({
    queryKey: cadmicroKeys.serie(valid ?? ''),
    queryFn: valid
      ? ({ signal }) =>
          fetchCadmicro<CadmicroSerie>(
            `/api/cadmicro/equipamentos?serie=${encodeURIComponent(valid)}`,
            signal
          )
      : skipToken,
    staleTime: SERIE_STALE_TIME_MS,
    gcTime: SERIE_STALE_TIME_MS,
    retry: retryCadmicro,
  })
}

/** Pessoa e equipamentos de um CPF (`data` é `null` se não tem equipamento). */
export function useCadmicroPessoa(cpf: string | null | undefined) {
  const query = useQuery(pessoaQueryOptions(cpf))
  const { refetch, dataUpdatedAt } = query
  const ultimaRenovacao = useRef(0)

  /**
   * Uma imagem não carregou. Só refaz a consulta (e então só uma vez por
   * minuto) se os dados já têm idade para a assinatura ter vencido; senão a
   * falha é do arquivo, e repetir a consulta só somaria uma leitura na
   * auditoria. `cancelRefetch: false` aproveita uma busca já em andamento em
   * vez de cancelá-la e recomeçar, o que as várias imagens que falham juntas
   * fariam.
   */
  const renovarArquivos = useCallback(() => {
    const agora = Date.now()
    if (
      !devePedirNovasUrls({
        dataUpdatedAt,
        ultimaRenovacao: ultimaRenovacao.current,
        agora,
      })
    ) {
      return
    }
    ultimaRenovacao.current = agora
    void refetch({ cancelRefetch: false })
  }, [refetch, dataUpdatedAt])

  return { ...query, cpfValido: parseCpf(cpf) !== null, renovarArquivos }
}

/** Cadastros de um nº de série. */
export function useCadmicroSerie(serial: string | null | undefined) {
  return useQuery(serieQueryOptions(serial))
}
