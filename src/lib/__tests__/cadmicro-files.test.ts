import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// CadMicro: o BFF só assina a leitura de uma URL do GCS que tenha exatamente o
// formato dos uploads do superapp, no bucket configurado e na pasta do dono do
// equipamento. Qualquer outra URL nunca é assinada.

const { parseCadmicroFileUrl, isCadmicroFileKind, CADMICRO_SIGNED_URL_TTL_MS } =
  await import('../cadmicro-files.ts')

const BUCKET = 'bucket-sintetico-staging'
// CPFs sintéticos (dígitos verificadores válidos, sem titular real)
const OWNER = '52998224725'
const OTHER = '11144477735'
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'

function url(
  overrides: {
    bucket?: string
    cpf?: string
    kind?: string
    file?: string
  } = {}
): string {
  const { bucket = BUCKET, cpf = OWNER, kind = 'serial' } = overrides
  const file = overrides.file ?? `${UUID}.png`
  return `https://storage.googleapis.com/${bucket}/mobilidade/${cpf}/${kind}/${file}`
}

function parse(
  value: unknown,
  expected: { cpf?: string; kind?: 'serial' | 'vehicle' | 'invoice' } = {}
) {
  return parseCadmicroFileUrl(value, {
    bucket: BUCKET,
    expectedCpf: expected.cpf ?? OWNER,
    expectedKind: expected.kind ?? 'serial',
  })
}

describe('parseCadmicroFileUrl: o que é aceito', () => {
  test('o formato dos uploads do superapp, para cada tipo e extensão', () => {
    for (const kind of ['serial', 'vehicle', 'invoice'] as const) {
      for (const ext of ['png', 'jpg', 'pdf']) {
        const parsed = parse(url({ kind, file: `${UUID}.${ext}` }), { kind })
        assert.ok(parsed, `${kind}.${ext}`)
        assert.equal(
          parsed.objectPath,
          `mobilidade/${OWNER}/${kind}/${UUID}.${ext}`
        )
        assert.equal(parsed.cpf, OWNER)
        assert.equal(parsed.kind, kind)
        assert.equal(parsed.isPdf, ext === 'pdf')
      }
    }
  })

  test('UUID em maiúsculas também vale', () => {
    const parsed = parse(url({ file: `${UUID.toUpperCase()}.jpg` }))
    assert.ok(parsed)
  })

  test('a validade da assinatura é de 15 minutos', () => {
    assert.equal(CADMICRO_SIGNED_URL_TTL_MS, 15 * 60 * 1000)
  })
})

describe('parseCadmicroFileUrl: o que é rejeitado', () => {
  test('valor que não é texto, ou vazio', () => {
    for (const value of [undefined, null, 42, {}, [], '', ' ']) {
      assert.equal(parse(value), null, JSON.stringify(value))
    }
  })

  test('outro host', () => {
    for (const host of [
      'evil.example.com',
      'storage.googleapis.com.evil.example.com',
      'evilstorage.googleapis.com',
      'bucket.storage.googleapis.com',
      'storage.cloud.google.com',
    ]) {
      assert.equal(
        parse(url().replace('storage.googleapis.com', host)),
        null,
        host
      )
    }
  })

  test('outro bucket, inclusive um que só começa igual', () => {
    assert.equal(parse(url({ bucket: 'outro-bucket' })), null)
    assert.equal(parse(url({ bucket: `${BUCKET}-evil` })), null)
    assert.equal(parse(url({ bucket: BUCKET.slice(0, -1) })), null)
  })

  test('bucket configurado inválido ou vazio nunca assina', () => {
    for (const bucket of ['', ' ', 'a', 'A/B', '../x', 'x y']) {
      assert.equal(
        parseCadmicroFileUrl(url(), {
          bucket,
          expectedCpf: OWNER,
          expectedKind: 'serial',
        }),
        null,
        JSON.stringify(bucket)
      )
    }
  })

  test('caminho fora de mobilidade/', () => {
    for (const path of [
      `${BUCKET}/${OWNER}/serial/${UUID}.png`,
      `${BUCKET}/uploads/${OWNER}/serial/${UUID}.png`,
      `${BUCKET}/mobilidade-x/${OWNER}/serial/${UUID}.png`,
      `${BUCKET}/Mobilidade/${OWNER}/serial/${UUID}.png`,
      `${BUCKET}/cursos/capa.png`,
    ]) {
      assert.equal(parse(`https://storage.googleapis.com/${path}`), null, path)
    }
  })

  test('CPF do caminho diferente do dono do equipamento', () => {
    assert.equal(parse(url({ cpf: OTHER })), null)
    assert.equal(parse(url(), { cpf: OTHER }), null)
  })

  test('CPF esperado inválido (não são 11 dígitos)', () => {
    for (const expectedCpf of [
      '',
      '123',
      `${OWNER}0`,
      '529.982.247-25',
      'abc',
    ]) {
      assert.equal(
        parseCadmicroFileUrl(url(), {
          bucket: BUCKET,
          expectedCpf,
          expectedKind: 'serial',
        }),
        null,
        expectedCpf
      )
    }
  })

  test('CPF do caminho que não tem 11 dígitos', () => {
    assert.equal(parse(url({ cpf: '5299822472' })), null)
    assert.equal(parse(url({ cpf: `${OWNER}5` })), null)
    assert.equal(parse(url({ cpf: '529.982.247-25' })), null)
  })

  test('tipo da pasta diferente do campo de origem', () => {
    assert.equal(parse(url({ kind: 'invoice' }), { kind: 'serial' }), null)
    assert.equal(parse(url({ kind: 'serial' }), { kind: 'vehicle' }), null)
  })

  test('tipo desconhecido, esperado ou na pasta', () => {
    assert.equal(parse(url({ kind: 'avatar' })), null)
    assert.equal(
      parseCadmicroFileUrl(url(), {
        bucket: BUCKET,
        expectedCpf: OWNER,
        expectedKind: 'avatar' as never,
      }),
      null
    )
  })

  test('extensão inválida', () => {
    for (const ext of ['gif', 'svg', 'html', 'exe', 'jpeg', 'PNG', 'Pdf', '']) {
      assert.equal(parse(url({ file: `${UUID}.${ext}` })), null, ext)
    }
    assert.equal(parse(url({ file: UUID })), null)
    assert.equal(parse(url({ file: `${UUID}.png.exe` })), null)
  })

  test('nome que não é um UUID', () => {
    for (const file of [
      'foto.png',
      `${UUID.slice(1)}.png`,
      `${UUID}0.png`,
      `g${UUID.slice(1)}.png`,
      '../x.png',
    ]) {
      assert.equal(parse(url({ file })), null, file)
    }
  })

  test('.. e variações de travessia de caminho', () => {
    const base = 'https://storage.googleapis.com'
    for (const value of [
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/../serial/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/../mobilidade/${OWNER}/serial/${UUID}.png`,
      `${base}/${BUCKET}/x/../mobilidade/${OWNER}/serial/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/%2e%2e/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/.%2e/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/%2E%2E%2F${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/..%5C${UUID}.png`,
    ]) {
      assert.equal(parse(value), null, value)
    }
  })

  test('barra duplicada, barra invertida e escapes no caminho', () => {
    const base = 'https://storage.googleapis.com'
    for (const value of [
      `${base}//${BUCKET}/mobilidade/${OWNER}/serial/${UUID}.png`,
      `${base}/${BUCKET}//mobilidade/${OWNER}/serial/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial//${UUID}.png`,
      `${base}/${BUCKET}\\mobilidade\\${OWNER}\\serial\\${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/${UUID}%2Epng`,
      `${base}/${BUCKET}/mobilidade%2F${OWNER}/serial/${UUID}.png`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/${UUID}.png%00`,
      `${base}/${BUCKET}/mobilidade/${OWNER}/serial/${UUID}.png/`,
    ]) {
      assert.equal(parse(value), null, value)
    }
  })

  test('query, fragmento, porta, usuário e protocolo', () => {
    const ok = url()
    for (const value of [
      `${ok}?X-Goog-Signature=abc`,
      `${ok}?`,
      `${ok}#`,
      `${ok}#frag`,
      ok.replace('https://', 'http://'),
      ok.replace('https://', 'ftp://'),
      ok.replace('storage.googleapis.com', 'storage.googleapis.com:8443'),
      ok.replace('storage.googleapis.com', 'storage.googleapis.com:443'),
      ok.replace('https://', 'https://user@'),
      ok.replace('https://', 'https://user:senha@'),
      ok.replace('https://', 'https://evil.example.com@'),
      ok.replace('https://', '//'),
      `  ${ok}`,
      `${ok} `,
      `${ok}\n`,
    ]) {
      assert.equal(parse(value), null, JSON.stringify(value))
    }
  })

  test('host em maiúsculas ou com ponto final não passa pela forma canônica', () => {
    assert.equal(
      parse(url().replace('storage.googleapis.com', 'STORAGE.GOOGLEAPIS.COM')),
      null
    )
    assert.equal(
      parse(url().replace('storage.googleapis.com', 'storage.googleapis.com.')),
      null
    )
  })

  test('URL gigante', () => {
    assert.equal(parse(`${url()}${'a'.repeat(3000)}`), null)
  })

  test('URL que não é URL', () => {
    for (const value of ['não é url', 'storage.googleapis.com', 'https://']) {
      assert.equal(parse(value), null, value)
    }
  })
})

describe('isCadmicroFileKind', () => {
  test('só os três tipos de arquivo', () => {
    for (const kind of ['serial', 'vehicle', 'invoice']) {
      assert.equal(isCadmicroFileKind(kind), true, kind)
    }
    for (const kind of ['', 'Serial', 'avatar', null, undefined, 1]) {
      assert.equal(isCadmicroFileKind(kind), false, String(kind))
    }
  })
})
