import {
  CADMICRO_MESSAGES,
  CADMICRO_PDF_MESSAGES,
  cadmicroError,
  errorNameForLog,
  isTimeoutError,
} from '@/lib/cadmicro-bff'
import { getCadmicroGcsConfig } from '@/lib/cadmicro-gcs'
import {
  CADMICRO_PDF_MAX_BYTES,
  looksLikePdf,
  validateSignedPdfUrl,
} from '@/lib/cadmicro-proxy'
import { isCadmicroEnabled } from '@/lib/feature-flags'

// A flag é lida a cada requisição: nunca pode congelar no build
export const dynamic = 'force-dynamic'

const MAX_REQUEST_BYTES = 8 * 1024
const GCS_TIMEOUT_MS = 20_000

class TooLargeError extends Error {
  constructor() {
    super('too large')
    this.name = 'TooLargeError'
  }
}

/** Lê o corpo da resposta até `maxBytes`; passando disso, desiste. */
async function readLimited(
  response: Response,
  maxBytes: number
): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new TooLargeError()
  if (!response.body) return new Uint8Array(0)

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new TooLargeError()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function readRequestUrl(request: Request): Promise<unknown> {
  const text = await request.text()
  if (text.length > MAX_REQUEST_BYTES) return undefined
  try {
    return (JSON.parse(text) as { url?: unknown } | null)?.url
  } catch {
    return undefined
  }
}

/**
 * Proxy de PDF para o react-pdf: o navegador manda a URL assinada que o BFF
 * emitiu (num POST, para ela não ficar em URL de requisição nem em log) e o
 * servidor baixa os bytes do GCS. Só PDF do CadMicro, no bucket do portal, com
 * assinatura da service account do portal, de até 7 MB e sem seguir redirect.
 * Nada daqui registra a URL, o caminho do objeto nem o conteúdo.
 */
export async function POST(request: Request) {
  if (!isCadmicroEnabled()) {
    return cadmicroError(CADMICRO_MESSAGES.notFoundResource, 404)
  }

  const config = getCadmicroGcsConfig()
  if (!config) {
    return cadmicroError(CADMICRO_PDF_MESSAGES.notConfigured, 503)
  }

  const requested = await readRequestUrl(request)
  const verdict = validateSignedPdfUrl(requested, {
    bucket: config.bucket,
    clientEmail: config.clientEmail,
  })
  if (!verdict.ok) {
    return verdict.reason === 'expired'
      ? cadmicroError(CADMICRO_PDF_MESSAGES.expired, 410)
      : cadmicroError(CADMICRO_PDF_MESSAGES.invalidRequest, 400)
  }

  // Aqui `requested` já passou na validação: é texto e tem o formato esperado
  const target = requested as string

  try {
    const upstream = await fetch(target, {
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(GCS_TIMEOUT_MS),
    })

    const status = upstream.status
    if (status !== 200) {
      console.warn('CadMicro: GCS recusou a leitura do arquivo', { status })
      // 400/403: assinatura vencida ou sem permissão de leitura
      if (status === 400 || status === 403) {
        return cadmicroError(CADMICRO_PDF_MESSAGES.expired, 410)
      }
      return cadmicroError(
        CADMICRO_PDF_MESSAGES.unavailable,
        status === 404 ? 404 : 502
      )
    }

    const bytes = await readLimited(upstream, CADMICRO_PDF_MAX_BYTES)
    if (!looksLikePdf(bytes)) {
      console.warn('CadMicro: arquivo recusado por não ser PDF')
      return cadmicroError(CADMICRO_PDF_MESSAGES.notPdf, 415)
    }

    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
      },
    })
  } catch (error) {
    if (error instanceof TooLargeError) {
      console.warn('CadMicro: arquivo recusado por tamanho')
      return cadmicroError(CADMICRO_PDF_MESSAGES.tooLarge, 413)
    }
    console.error('CadMicro: falha ao baixar arquivo', {
      error: errorNameForLog(error),
    })
    return isTimeoutError(error)
      ? cadmicroError(CADMICRO_MESSAGES.timeout, 504)
      : cadmicroError(CADMICRO_PDF_MESSAGES.unavailable, 502)
  }
}
