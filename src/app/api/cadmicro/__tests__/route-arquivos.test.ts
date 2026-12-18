import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import {
  BUCKET,
  CPF,
  OWNER_CPF,
  UUID_A,
  clearGcsEnv,
  registerBffHooks,
  resetHarness,
  setGcsEnv,
  signedPdfUrl,
} from './support/bff-harness.ts'

// CadMicro: proxy de PDF do BFF. O servidor baixa do GCS a URL assinada que o
// próprio portal emitiu e devolve os bytes. Aqui o `fetch` é sintético: nada de
// rede, e a asserção principal é para onde o servidor NÃO vai.

registerBffHooks()
resetHarness()
const { POST } = await import('../arquivos/route.ts')

const ORIGINAL_FLAG = process.env.FEATURE_CADMICRO
const ORIGINAL_MOCK = process.env.CADMICRO_MOCK_DATA
const originalFetch = globalThis.fetch
const originalConsole = { ...console }

let fetched: { url: string; init: RequestInit | undefined }[] = []
let upstream: () => Response | Promise<Response>

const PDF = new TextEncoder().encode('%PDF-1.7\n%conteúdo sintético\n%%EOF')

function setFlag(value: string | undefined): void {
  if (value === undefined)
    Reflect.deleteProperty(process.env, 'FEATURE_CADMICRO')
  else process.env.FEATURE_CADMICRO = value
}

beforeEach(() => {
  fetched = []
  upstream = () =>
    new Response(PDF, {
      status: 200,
      headers: { 'content-type': 'application/pdf' },
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetched.push({ url: String(input), init })
    return upstream()
  }) as typeof fetch
  setFlag('true')
  Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  setGcsEnv()
  console.warn = () => {}
  console.error = () => {}
})

afterEach(() => {
  globalThis.fetch = originalFetch
  setFlag(ORIGINAL_FLAG)
  if (ORIGINAL_MOCK === undefined)
    Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  else process.env.CADMICRO_MOCK_DATA = ORIGINAL_MOCK
  clearGcsEnv()
  Object.assign(console, originalConsole)
})

async function call(body: unknown, raw = false) {
  const response = await POST(
    new Request('http://localhost/api/cadmicro/arquivos', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw ? (body as string) : JSON.stringify(body),
    })
  )
  const bytes = new Uint8Array(await response.arrayBuffer())
  return { response, bytes, text: new TextDecoder().decode(bytes) }
}

describe('POST /api/cadmicro/arquivos: o caminho feliz', () => {
  test('baixa a URL assinada e devolve os bytes do PDF, sem cache', async () => {
    const url = signedPdfUrl(CPF)
    const { response, bytes } = await call({ url })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual([...bytes], [...PDF])
    assert.equal(fetched.length, 1)
    assert.equal(fetched[0].url, url)
  })

  test('não segue redirecionamento e tem timeout', async () => {
    await call({ url: signedPdfUrl(CPF) })
    assert.equal(fetched[0].init?.redirect, 'manual')
    assert.ok(fetched[0].init?.signal instanceof AbortSignal)
  })
})

describe('POST /api/cadmicro/arquivos: flag e configuração', () => {
  test('flag desligada: 404 sem chamar o GCS', async () => {
    for (const value of [undefined, '', 'false', 'TRUE']) {
      setFlag(value)
      const { response } = await call({ url: signedPdfUrl(CPF) })
      assert.equal(response.status, 404, String(value))
    }
    assert.equal(fetched.length, 0)
  })

  test('sem credenciais do GCS: 503 sem chamar o GCS', async () => {
    clearGcsEnv()
    const { response } = await call({ url: signedPdfUrl(CPF) })
    assert.equal(response.status, 503)
    assert.equal(fetched.length, 0)
  })
})

describe('POST /api/cadmicro/arquivos: o servidor nunca vai para onde o corpo mandar', () => {
  const rejected = async (body: unknown, label: string, raw = false) => {
    const { response } = await call(body, raw)
    assert.equal(response.status, 400, label)
    assert.equal(fetched.length, 0, `${label}: o servidor fez uma requisição`)
  }

  test('corpo que não é JSON, vazio, sem url ou com url que não é texto', async () => {
    await rejected('não é json', 'texto', true)
    await rejected('', 'vazio', true)
    await rejected({}, 'sem url')
    await rejected({ url: 42 }, 'número')
    await rejected({ url: null }, 'null')
    await rejected({ url: ['x'] }, 'lista')
  })

  test('corpo gigante', async () => {
    await rejected({ url: 'x'.repeat(20_000) }, 'gigante')
  })

  test('hosts internos e de nuvem (SSRF)', async () => {
    const base = signedPdfUrl(CPF)
    for (const host of [
      'http://169.254.169.254/computeMetadata/v1/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'http://localhost:3000/api/auth/logout',
      'http://127.0.0.1:4010/mobilidade/inspection/people/x',
      'https://evil.example.com/x.pdf',
      base.replace('storage.googleapis.com', 'evil.example.com'),
      base.replace(
        'https://',
        'https://storage.googleapis.com@evil.example.com/#'
      ),
      base.replace('storage.googleapis.com', 'storage.googleapis.com:8443'),
    ]) {
      await rejected({ url: host }, host)
    }
  })

  test('PDF de outro bucket, fora de mobilidade/ ou imagem', async () => {
    await rejected(
      { url: signedPdfUrl(CPF, 'invoice', { bucket: 'outro-bucket' }) },
      'bucket'
    )
    await rejected(
      { url: signedPdfUrl(CPF, 'invoice', { file: `${UUID_A}.png` }) },
      'png'
    )
    await rejected(
      { url: signedPdfUrl(CPF).replace('/mobilidade/', '/cursos/') },
      'prefixo'
    )
    await rejected(
      { url: signedPdfUrl(CPF).replace('/invoice/', '/avatar/') },
      'tipo'
    )
    await rejected(
      { url: signedPdfUrl(CPF).replace(`/${CPF}/`, '/../') },
      'travessia'
    )
  })

  test('URL sem assinatura ou assinada por outra service account', async () => {
    await rejected({ url: signedPdfUrl(CPF).split('?')[0] }, 'sem assinatura')
    await rejected(
      {
        url: signedPdfUrl(CPF).replace(
          'portal%40projeto-sintetico',
          'outra%40outro-projeto'
        ),
      },
      'outra conta'
    )
  })

  test('URL assinada com validade maior que a do portal', async () => {
    await rejected(
      {
        url: signedPdfUrl(CPF).replace(
          'X-Goog-Expires=900',
          'X-Goog-Expires=604800'
        ),
      },
      'validade'
    )
  })

  test('PDF de qualquer CPF assinado pelo portal é aceito (a assinatura é a autorização)', async () => {
    const { response } = await call({ url: signedPdfUrl(OWNER_CPF, 'serial') })
    assert.equal(response.status, 200)
  })
})

describe('POST /api/cadmicro/arquivos: respostas do GCS', () => {
  test('URL já vencida: 410 sem chamar o GCS', async () => {
    const { response } = await call({
      url: signedPdfUrl(CPF, 'invoice', {
        date: new Date(Date.now() - 20 * 60 * 1000),
      }),
    })
    assert.equal(response.status, 410)
    assert.equal(fetched.length, 0)
  })

  test('GCS recusa (400/403): 410, assinatura vencida ou sem permissão', async () => {
    for (const status of [400, 403]) {
      upstream = () =>
        new Response('<Error>SignatureDoesNotMatch</Error>', { status })
      const { response, text } = await call({ url: signedPdfUrl(CPF) })
      assert.equal(response.status, 410, String(status))
      assert.doesNotMatch(text, /SignatureDoesNotMatch/)
    }
  })

  test('GCS 404: 404; outros status: 502, sem repassar o corpo do GCS', async () => {
    upstream = () => new Response('<Error>NoSuchKey</Error>', { status: 404 })
    assert.equal((await call({ url: signedPdfUrl(CPF) })).response.status, 404)
    for (const status of [301, 302, 307, 429, 500, 503]) {
      upstream = () =>
        new Response('corpo', {
          status,
          headers: { location: 'http://evil.example.com' },
        })
      const { response, text } = await call({ url: signedPdfUrl(CPF) })
      assert.equal(response.status, 502, String(status))
      assert.doesNotMatch(text, /corpo|evil/)
    }
  })

  test('arquivo que não é PDF: 415', async () => {
    for (const body of ['<html>página</html>', '\x89PNG\r\n\x1a\n', '']) {
      upstream = () =>
        new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        })
      const { response } = await call({ url: signedPdfUrl(CPF) })
      assert.equal(response.status, 415, JSON.stringify(body.slice(0, 8)))
    }
  })

  test('maior que 7 MB: 413, pelo content-length ou pelo tamanho lido', async () => {
    const big = new Uint8Array(7 * 1024 * 1024 + 1)
    big.set(PDF)
    upstream = () =>
      new Response(big, {
        status: 200,
        headers: { 'content-length': String(big.length) },
      })
    assert.equal((await call({ url: signedPdfUrl(CPF) })).response.status, 413)

    // sem content-length (chunked): o limite vale pelo que foi lido
    upstream = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(big.slice(0, 5 * 1024 * 1024))
            controller.enqueue(big.slice(5 * 1024 * 1024))
            controller.close()
          },
        }),
        { status: 200 }
      )
    assert.equal((await call({ url: signedPdfUrl(CPF) })).response.status, 413)
  })

  test('exatamente 7 MB passa', async () => {
    const exact = new Uint8Array(7 * 1024 * 1024)
    exact.set(PDF)
    upstream = () => new Response(exact, { status: 200 })
    const { response, bytes } = await call({ url: signedPdfUrl(CPF) })
    assert.equal(response.status, 200)
    assert.equal(bytes.length, exact.length)
  })

  test('timeout: 504; erro de rede: 502 sem a mensagem original', async () => {
    upstream = () => {
      throw new DOMException('timeout', 'TimeoutError')
    }
    assert.equal((await call({ url: signedPdfUrl(CPF) })).response.status, 504)

    upstream = () => {
      throw new TypeError(`fetch failed ${CPF}`)
    }
    const { response, text } = await call({ url: signedPdfUrl(CPF) })
    assert.equal(response.status, 502)
    assert.doesNotMatch(text, new RegExp(CPF))
  })

  test('toda resposta de erro sai com Cache-Control: no-store', async () => {
    for (const status of [400, 403, 404, 500]) {
      upstream = () => new Response('x', { status })
      const { response } = await call({ url: signedPdfUrl(CPF) })
      assert.equal(
        response.headers.get('cache-control'),
        'no-store',
        String(status)
      )
    }
    assert.equal(
      (await call('não é json', true)).response.headers.get('cache-control'),
      'no-store'
    )
  })
})
