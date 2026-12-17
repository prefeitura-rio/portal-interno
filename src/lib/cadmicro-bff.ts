/**
 * CadMicro: pedaços comuns dos Route Handlers do BFF (`src/app/api/cadmicro`).
 *
 * Toda resposta sai com `Cache-Control: no-store`: são dados pessoais de
 * terceiros e URLs assinadas de 15 minutos. Os erros vão em português, no
 * formato `{ error }`. Nada aqui (nem nos handlers) registra CPF, nº de série,
 * URL ou corpo de resposta: os logs levam mensagem fixa e, no máximo, o status
 * ou o nome do erro.
 */
import { MENSAGEM_PESSOA_NAO_ENCONTRADA } from '@/lib/cadmicro-format'
import { NextResponse } from 'next/server'

/** Tempo máximo de espera pelo RMI (o RMI tem 5 s; aqui sobra folga). */
export const CADMICRO_RMI_TIMEOUT_MS = 10_000

export const CADMICRO_MESSAGES = {
  notFoundResource: 'Recurso não encontrado.',
  invalidCpf: 'CPF inválido.',
  invalidSerial: 'Número de série inválido.',
  sessionExpired: 'Sessão expirada. Entre novamente.',
  forbidden: 'Você não tem permissão para consultar o CadMicro.',
  personNotFound: MENSAGEM_PESSOA_NAO_ENCONTRADA,
  unavailable:
    'Serviço de autorização indisponível. Tente de novo em instantes.',
  timeout: 'A consulta demorou demais. Tente de novo.',
  generic: 'Não foi possível consultar o cadastro. Tente de novo em instantes.',
} as const

export function cadmicroJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export function cadmicroError(message: string, status: number): NextResponse {
  return cadmicroJson({ error: message }, status)
}

/**
 * Status e mensagem para uma resposta de erro do RMI. Só os status que o
 * contrato prevê passam como estão; 500 e qualquer outro viram 502 genérico.
 */
export function mapRmiStatus(
  status: number,
  context: { invalid: string; notFound?: string }
): { status: number; message: string } {
  switch (status) {
    case 400:
      return { status: 400, message: context.invalid }
    case 401:
      return { status: 401, message: CADMICRO_MESSAGES.sessionExpired }
    case 403:
      return { status: 403, message: CADMICRO_MESSAGES.forbidden }
    case 404:
      return context.notFound
        ? { status: 404, message: context.notFound }
        : { status: 502, message: CADMICRO_MESSAGES.generic }
    case 503:
      return { status: 503, message: CADMICRO_MESSAGES.unavailable }
    case 504:
      return { status: 504, message: CADMICRO_MESSAGES.timeout }
    default:
      return { status: 502, message: CADMICRO_MESSAGES.generic }
  }
}

export function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' || error.name === 'AbortError')
  )
}

/** Resposta para uma exceção ao chamar o RMI (rede, timeout, configuração). */
export function responseForRmiException(error: unknown): NextResponse {
  return isTimeoutError(error)
    ? cadmicroError(CADMICRO_MESSAGES.timeout, 504)
    : cadmicroError(CADMICRO_MESSAGES.generic, 502)
}

/**
 * Nome do erro para o log: nunca a mensagem, que pode trazer o caminho da
 * requisição (com CPF ou nº de série) ou um pedaço do corpo.
 */
export function errorNameForLog(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}

export const CADMICRO_PDF_MESSAGES = {
  invalidRequest: 'Pedido de arquivo inválido.',
  expired: 'O link do arquivo expirou. Recarregue a consulta.',
  unavailable: 'Arquivo indisponível.',
  tooLarge: 'O arquivo é grande demais para visualizar aqui.',
  notPdf: 'O arquivo não é um PDF válido.',
  notConfigured: 'Visualização de arquivos indisponível no momento.',
} as const
