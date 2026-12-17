/**
 * CadMicro: validação do pedido de PDF ao proxy do BFF (`POST
 * /api/cadmicro/arquivos`).
 *
 * O pdf.js (react-pdf) baixa o PDF por `fetch`, e o CORS do bucket não está
 * liberado para o portal. Por isso o navegador manda ao BFF a URL assinada que
 * o próprio BFF emitiu, e o servidor baixa os bytes. O proxy é um ponto de
 * entrada que faz requisição a partir do servidor: só aceita a URL no formato
 * exato do que o portal assina (host, bucket, caminho do upload, PDF, os seis
 * parâmetros da assinatura V4, a nossa service account e a validade de 15
 * min). O host é fixo, então o corpo do pedido nunca escolhe para onde o
 * servidor faz a requisição.
 *
 * Módulo puro (sem rede e sem credenciais): testável sem GCS.
 */
import {
  CADMICRO_GCS_HOST,
  CADMICRO_SIGNED_URL_TTL_MS,
  parseCadmicroFileUrl,
} from '@/lib/cadmicro-files'

/** Tamanho máximo do PDF: o limite de upload do superapp (7 MB). */
export const CADMICRO_PDF_MAX_BYTES = 7 * 1024 * 1024

const MAX_SIGNED_URL_LENGTH = 4096
const SIGNATURE_PARAMS = [
  'X-Goog-Algorithm',
  'X-Goog-Credential',
  'X-Goog-Date',
  'X-Goog-Expires',
  'X-Goog-SignedHeaders',
  'X-Goog-Signature',
] as const
const PATH_PATTERN =
  /^\/[^/]+\/mobilidade\/(\d{11})\/(serial|vehicle|invoice)\//
const GOOG_DATE_PATTERN = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/

export type PdfRequestRejection = 'invalid' | 'expired'

export type PdfRequestVerdict =
  | { ok: true; objectPath: string }
  | { ok: false; reason: PdfRequestRejection }

const INVALID: PdfRequestVerdict = { ok: false, reason: 'invalid' }

/** Instante (ms) de `X-Goog-Date` (`20260101T120000Z`), ou `null`. */
function parseGoogDate(value: string): number | null {
  const match = GOOG_DATE_PATTERN.exec(value)
  if (!match) return null
  const [, year, month, day, hour, minute, second] = match.map(Number)
  const time = Date.UTC(year, month - 1, day, hour, minute, second)
  return Number.isNaN(time) ? null : time
}

/**
 * Valida a URL assinada recebida no corpo do pedido. `clientEmail` e `bucket`
 * vêm da configuração do portal (`GCS_CLIENT_EMAIL`, `GCS_BUCKET_NAME`).
 */
export function validateSignedPdfUrl(
  url: unknown,
  {
    bucket,
    clientEmail,
    now = Date.now(),
  }: { bucket: string; clientEmail: string; now?: number }
): PdfRequestVerdict {
  if (typeof url !== 'string') return INVALID
  if (url.length === 0 || url.length > MAX_SIGNED_URL_LENGTH) return INVALID
  if (!bucket || !clientEmail) return INVALID

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return INVALID
  }

  if (parsed.protocol !== 'https:') return INVALID
  if (parsed.hostname !== CADMICRO_GCS_HOST) return INVALID
  if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') {
    return INVALID
  }
  if (parsed.hash !== '') return INVALID

  // O caminho tem de chegar já na forma canônica: o parser do URL resolve `..`
  // e `%2e%2e` sozinho, e o que o servidor pede ao GCS não pode diferir do que
  // foi validado
  if (url.split('?')[0] !== `https://${CADMICRO_GCS_HOST}${parsed.pathname}`) {
    return INVALID
  }

  // Só os seis parâmetros da assinatura, cada um uma vez
  const keys = [...parsed.searchParams.keys()]
  if (keys.length !== SIGNATURE_PARAMS.length) return INVALID
  if (new Set(keys).size !== keys.length) return INVALID
  for (const key of SIGNATURE_PARAMS) {
    if (!parsed.searchParams.get(key)) return INVALID
  }
  if (parsed.searchParams.get('X-Goog-Algorithm') !== 'GOOG4-RSA-SHA256') {
    return INVALID
  }
  // Assinado pela service account do portal, não por outra qualquer
  const credential = parsed.searchParams.get('X-Goog-Credential') ?? ''
  if (!credential.startsWith(`${clientEmail}/`)) return INVALID

  const expires = Number(parsed.searchParams.get('X-Goog-Expires'))
  if (!Number.isInteger(expires) || expires <= 0) return INVALID
  if (expires * 1000 > CADMICRO_SIGNED_URL_TTL_MS) return INVALID

  const signedAt = parseGoogDate(parsed.searchParams.get('X-Goog-Date') ?? '')
  if (signedAt === null) return INVALID

  // O caminho tem de ser o de um PDF do CadMicro no bucket configurado
  const pathMatch = PATH_PATTERN.exec(parsed.pathname)
  if (!pathMatch) return INVALID
  const [, cpf, kind] = pathMatch
  const file = parseCadmicroFileUrl(
    `https://${CADMICRO_GCS_HOST}${parsed.pathname}`,
    {
      bucket,
      expectedCpf: cpf,
      expectedKind: kind as 'serial' | 'vehicle' | 'invoice',
    }
  )
  if (!file || !file.isPdf) return INVALID

  // Já vencida: nem vale pedir ao GCS (1 min de folga para o relógio)
  if (now > signedAt + expires * 1000 + 60 * 1000) {
    return { ok: false, reason: 'expired' }
  }
  // Assinada no futuro (relógio errado ou URL forjada)
  if (signedAt > now + 5 * 60 * 1000) return INVALID

  return { ok: true, objectPath: file.objectPath }
}

/** Os PDFs começam com `%PDF-`; o `content-type` do objeto não é confiável. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  )
}
