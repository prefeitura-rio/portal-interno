import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, test } from 'node:test'

// CadMicro: o proxy de PDF faz requisição a partir do servidor. Só aceita a
// URL assinada no formato exato do que o portal emite; o corpo do pedido nunca
// escolhe para onde o servidor vai.

const SRC_ROOT = new URL('../../', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      return nextResolve(
        new URL(`${specifier.slice(2)}.ts`, SRC_ROOT).href,
        context
      )
    }
    return nextResolve(specifier, context)
  },
})

const { validateSignedPdfUrl, looksLikePdf, CADMICRO_PDF_MAX_BYTES } =
  await import('../cadmicro-proxy.ts')

const BUCKET = 'bucket-sintetico-staging'
const EMAIL = 'portal@projeto-sintetico.iam.gserviceaccount.com'
const CPF = '52998224725'
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

function signed(
  overrides: {
    path?: string
    params?: Record<string, string | null>
    host?: string
    scheme?: string
    extra?: string
  } = {}
): string {
  const params: Record<string, string | null> = {
    'X-Goog-Algorithm': 'GOOG4-RSA-SHA256',
    'X-Goog-Credential': `${EMAIL}/20261216/auto/storage/goog4_request`,
    'X-Goog-Date': '20261216T120000Z',
    'X-Goog-Expires': '900',
    'X-Goog-SignedHeaders': 'host',
    'X-Goog-Signature': 'abcdef0123456789',
    ...overrides.params,
  }
  const query = Object.entries(params)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`)
    .join('&')
  const path =
    overrides.path ?? `/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.pdf`
  return `${overrides.scheme ?? 'https'}://${overrides.host ?? 'storage.googleapis.com'}${path}?${query}${overrides.extra ?? ''}`
}

const validate = (url: unknown, now = NOW) =>
  validateSignedPdfUrl(url, { bucket: BUCKET, clientEmail: EMAIL, now })

describe('validateSignedPdfUrl: o que é aceito', () => {
  test('a URL que o portal assina para um PDF, de qualquer tipo de arquivo', () => {
    for (const kind of ['serial', 'vehicle', 'invoice']) {
      const verdict = validate(
        signed({ path: `/${BUCKET}/mobilidade/${CPF}/${kind}/${UUID}.pdf` })
      )
      assert.deepEqual(verdict, {
        ok: true,
        objectPath: `mobilidade/${CPF}/${kind}/${UUID}.pdf`,
      })
    }
  })

  test('com folga de 1 min depois do vencimento (relógio)', () => {
    assert.equal(validate(signed(), NOW + 15 * 60 * 1000 + 30 * 1000).ok, true)
  })
})

describe('validateSignedPdfUrl: o que é rejeitado', () => {
  const invalid = (value: unknown, label: string) =>
    assert.deepEqual(validate(value), { ok: false, reason: 'invalid' }, label)

  test('não é texto, ou é vazio ou gigante', () => {
    for (const value of [undefined, null, 1, {}, [], '', 'x'.repeat(5000)]) {
      invalid(value, JSON.stringify(value)?.slice(0, 20))
    }
  })

  test('outro host: o servidor nunca faz requisição para fora do GCS', () => {
    for (const host of [
      'evil.example.com',
      'storage.googleapis.com.evil.example.com',
      'bucket.storage.googleapis.com',
      'localhost',
      '127.0.0.1',
      '169.254.169.254',
      'metadata.google.internal',
      'storage.googleapis.com:8443',
      'user@evil.example.com',
      'storage.googleapis.com@evil.example.com',
    ]) {
      invalid(signed({ host }), host)
    }
  })

  test('protocolo que não é https', () => {
    for (const scheme of ['http', 'ftp', 'file', 'gs']) {
      invalid(signed({ scheme }), scheme)
    }
  })

  test('outro bucket, outro prefixo, imagem no lugar de PDF', () => {
    for (const path of [
      `/outro-bucket/mobilidade/${CPF}/invoice/${UUID}.pdf`,
      `/${BUCKET}/cursos/${CPF}/invoice/${UUID}.pdf`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.png`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.jpg`,
      `/${BUCKET}/mobilidade/${CPF}/avatar/${UUID}.pdf`,
      `/${BUCKET}/mobilidade/1234/invoice/${UUID}.pdf`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.pdf/extra`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/../invoice/${UUID}.pdf`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/%2e%2e/${UUID}.pdf`,
      `/${BUCKET}//mobilidade/${CPF}/invoice/${UUID}.pdf`,
      `/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.PDF`,
    ]) {
      invalid(signed({ path }), path)
    }
  })

  test('sem assinatura, ou faltando qualquer um dos seis parâmetros', () => {
    for (const key of [
      'X-Goog-Algorithm',
      'X-Goog-Credential',
      'X-Goog-Date',
      'X-Goog-Expires',
      'X-Goog-SignedHeaders',
      'X-Goog-Signature',
    ]) {
      invalid(signed({ params: { [key]: null } }), key)
      invalid(signed({ params: { [key]: '' } }), `${key} vazio`)
    }
    invalid(
      `https://storage.googleapis.com/${BUCKET}/mobilidade/${CPF}/invoice/${UUID}.pdf`,
      'sem query'
    )
  })

  test('parâmetro a mais, repetido ou fragmento', () => {
    invalid(signed({ extra: '&alt=media' }), 'alt')
    invalid(signed({ extra: '&X-Goog-Signature=outra' }), 'repetido')
    invalid(`${signed()}#frag`, 'fragmento')
    invalid(
      signed({ extra: '&response-content-disposition=attachment' }),
      'resp'
    )
  })

  test('assinada por outra service account, ou algoritmo diferente', () => {
    invalid(
      signed({
        params: {
          'X-Goog-Credential':
            'outra@outro.iam.gserviceaccount.com/20261216/auto/storage/goog4_request',
        },
      }),
      'credencial'
    )
    invalid(
      signed({
        params: {
          'X-Goog-Credential': `${EMAIL}x/20261216/auto/storage/goog4_request`,
        },
      }),
      'prefixo'
    )
    invalid(
      signed({ params: { 'X-Goog-Algorithm': 'GOOG4-HMAC-SHA256' } }),
      'alg'
    )
  })

  test('validade acima dos 15 min do portal, zero, negativa ou não numérica', () => {
    for (const expires of [
      '901',
      '604800',
      '0',
      '-1',
      '1.5',
      'abc',
      '900abc',
    ]) {
      invalid(signed({ params: { 'X-Goog-Expires': expires } }), expires)
    }
  })

  test('data de assinatura inválida ou no futuro', () => {
    for (const date of [
      '2026-12-16',
      '20261316T120000Z',
      'x',
      '20261216T120000',
    ]) {
      invalid(signed({ params: { 'X-Goog-Date': date } }), date)
    }
    invalid(signed({ params: { 'X-Goog-Date': '20261216T130000Z' } }), 'futuro')
  })

  test('configuração vazia nunca valida', () => {
    for (const config of [
      { bucket: '', clientEmail: EMAIL },
      { bucket: BUCKET, clientEmail: '' },
    ]) {
      assert.equal(
        validateSignedPdfUrl(signed(), { ...config, now: NOW }).ok,
        false
      )
    }
  })
})

describe('validateSignedPdfUrl: URL vencida', () => {
  test('depois da validade e da folga, responde "expired" sem pedir ao GCS', () => {
    assert.deepEqual(validate(signed(), NOW + 17 * 60 * 1000), {
      ok: false,
      reason: 'expired',
    })
  })
})

describe('looksLikePdf e limite', () => {
  test('só quem começa com %PDF-', () => {
    assert.equal(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n...')), true)
    for (const text of ['', '%PDF', 'PDF-1.7', '<html>', '\x89PNG\r\n']) {
      assert.equal(looksLikePdf(new TextEncoder().encode(text)), false, text)
    }
  })

  test('limite de 7 MB, o do upload do superapp', () => {
    assert.equal(CADMICRO_PDF_MAX_BYTES, 7 * 1024 * 1024)
  })
})
