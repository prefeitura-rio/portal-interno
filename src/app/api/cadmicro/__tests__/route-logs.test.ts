import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { inspect } from 'node:util'
import {
  BUCKET,
  CPF,
  CPF_MASKED,
  OWNER_CPF,
  UUID_A,
  clearGcsEnv,
  objectUrl,
  params,
  registerBffHooks,
  resetHarness,
  rmi,
  setGcsEnv,
  signedPdfUrl,
} from './support/bff-harness.ts'

// CadMicro: o BFF trata dados pessoais de terceiros e URLs de arquivo que levam
// o CPF do dono. Nada disso (CPF, nº de série, URL crua ou assinada, caminho do
// objeto, nome, corpo de resposta) pode ir para os logs do container: mensagem
// fixa e, no máximo, o status ou o nome do erro.

const SOURCES = [
  '../pessoas/[cpf]/route.ts',
  '../equipamentos/route.ts',
  '../arquivos/route.ts',
  '../../../../lib/cadmicro-proxy.ts',
  '../../../../lib/cadmicro-bff.ts',
  '../../../../lib/cadmicro-gcs.ts',
  '../../../../lib/cadmicro-files.ts',
  '../../../../lib/cadmicro-params.ts',
  '../../../../types/cadmicro.ts',
].map(path => ({
  path,
  code: readFileSync(new URL(path, import.meta.url), 'utf8'),
}))

/** Remove strings, template literals e comentários, mantendo só o código. */
function stripLiterals(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/`(?:\\[\s\S]|\$\{[^}]*\}|[^`\\])*`/g, literal => {
      const expressions = literal.match(/\$\{[^}]*\}/g) ?? []
      return ` ${expressions.join(' ')} `
    })
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
}

/** Argumentos (já sem literais) de cada chamada console.<método>(...). */
function consoleCalls(code: string): { method: string; args: string }[] {
  const calls: { method: string; args: string }[] = []
  const pattern = /console\.(\w+)\s*\(/g
  let match = pattern.exec(code)
  while (match !== null) {
    let depth = 1
    let index = match.index + match[0].length
    const start = index
    while (index < code.length && depth > 0) {
      if (code[index] === '(') depth++
      if (code[index] === ')') depth--
      index++
    }
    calls.push({ method: match[1], args: code.slice(start, index - 1) })
    match = pattern.exec(code)
  }
  return calls
}

// Único conteúdo permitido além da mensagem fixa (sem espaços)
const ALLOWED_ARGS = new Set([
  "''",
  "'',{status}",
  "'',{error:errorNameForLog(error)}",
])

describe('logs do BFF do CadMicro: o código', () => {
  test('só console.warn e console.error, com mensagem fixa e no máximo status ou nome do erro', () => {
    let total = 0
    for (const { path, code } of SOURCES) {
      for (const { method, args } of consoleCalls(stripLiterals(code))) {
        total++
        assert.ok(
          method === 'warn' || method === 'error',
          `${path}: console.${method}`
        )
        assert.ok(
          ALLOWED_ARGS.has(args.replace(/\s+/g, '').replace(/,\}/g, '}')),
          `${path}: argumentos fora da lista permitida: ${args.trim()}`
        )
      }
    }
    assert.ok(total >= 6, `esperava as chamadas dos handlers, achei ${total}`)
  })

  test('nenhum handler escreve em stdout/stderr por outro caminho', () => {
    for (const { path, code } of SOURCES) {
      const stripped = stripLiterals(code)
      assert.doesNotMatch(stripped, /process\.std(out|err)/, path)
      assert.doesNotMatch(stripped, /\bdebugger\b/, path)
    }
  })

  test('as mensagens fixas não interpolam valores', () => {
    for (const { path, code } of SOURCES) {
      for (const match of code.matchAll(/console\.\w+\s*\(\s*(`[^`]*`)/g)) {
        assert.doesNotMatch(match[1], /\$\{/, `${path}: ${match[1]}`)
      }
    }
  })
})

registerBffHooks()
const harness = resetHarness()
const pessoas = await import('../pessoas/[cpf]/route.ts')
const equipamentos = await import('../equipamentos/route.ts')
const arquivos = await import('../arquivos/route.ts')

const SERIAL = 'AB-123-XYZ'
const NAME = 'Ana Paula Sintetica'

// Tudo que não pode aparecer em nenhuma linha de log
const FORBIDDEN = [
  CPF,
  CPF_MASKED,
  OWNER_CPF,
  '529.982',
  '52998224',
  SERIAL,
  'AB123XYZ',
  'AB-123',
  NAME,
  'storage.googleapis.com',
  'assinada.test',
  'X-Goog-Signature',
  UUID_A,
  'mobilidade/',
  'numero-serie.png',
  '/people/',
  'serial_number',
]

const ORIGINAL_FLAG = process.env.FEATURE_CADMICRO
const ORIGINAL_MOCK = process.env.CADMICRO_MOCK_DATA
const original = {
  log: console.log,
  info: console.info,
  debug: console.debug,
  warn: console.warn,
  error: console.error,
}
let lines: string[] = []

function capture(...args: unknown[]): void {
  lines.push(
    args
      .map(arg => (typeof arg === 'string' ? arg : inspect(arg, { depth: 6 })))
      .join(' ')
  )
}

beforeEach(() => {
  resetHarness()
  lines = []
  process.env.FEATURE_CADMICRO = 'true'
  Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  setGcsEnv()
  console.log = capture
  console.info = capture
  console.debug = capture
  console.warn = capture
  console.error = capture
})

afterEach(() => {
  if (ORIGINAL_FLAG === undefined)
    Reflect.deleteProperty(process.env, 'FEATURE_CADMICRO')
  else process.env.FEATURE_CADMICRO = ORIGINAL_FLAG
  if (ORIGINAL_MOCK === undefined)
    Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  else process.env.CADMICRO_MOCK_DATA = ORIGINAL_MOCK
  clearGcsEnv()
  Object.assign(console, original)
})

async function pessoa(cpf: string = CPF): Promise<number> {
  const response = await pessoas.GET(
    new Request(`http://localhost/api/cadmicro/pessoas/${cpf}`),
    params(cpf)
  )
  await response.text()
  return response.status
}

async function serie(value: string = SERIAL): Promise<number> {
  const url = new URL('http://localhost/api/cadmicro/equipamentos')
  url.searchParams.set('serie', value)
  const response = await equipamentos.GET(new Request(url))
  await response.text()
  return response.status
}

function assertClean(label: string): void {
  const output = lines.join('\n')
  for (const value of FORBIDDEN) {
    assert.ok(
      !output.includes(value),
      `${label}: o log contém "${value}":\n${output}`
    )
  }
}

const VEHICLE = {
  id: 'v1',
  role: 'owner',
  serial_number: SERIAL,
  has_invoice: true,
  serial_number_photo_url: objectUrl(CPF, 'serial', `${UUID_A}.png`),
  serial_number_photo_file_name: 'numero-serie.png',
  conductors: [{ cpf: OWNER_CPF, name: 'Beto' }],
}

describe('logs do proxy de PDF: em execução', () => {
  const originalFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  async function pedir(url: string): Promise<number> {
    const response = await arquivos.POST(
      new Request('http://localhost/api/cadmicro/arquivos', {
        method: 'POST',
        body: JSON.stringify({ url }),
      })
    )
    await response.arrayBuffer()
    return response.status
  }

  test('nenhum desfecho (sucesso, recusa do GCS, exceção, URL inválida) registra URL, CPF ou caminho', async () => {
    const url = signedPdfUrl(CPF)
    const respostas: (() => Response)[] = [
      () => new Response(`%PDF-1.7 conteúdo com ${CPF}`),
      () => new Response(`<Error>${url} ${NAME}</Error>`, { status: 403 }),
      () => new Response(`<Error>${url}</Error>`, { status: 404 }),
      () => new Response(`${url}`, { status: 500 }),
      () => new Response(`<html>${url}</html>`),
      () => {
        throw new TypeError(`fetch failed ${url} ${CPF} ${NAME}`)
      },
      () => {
        throw new DOMException(`timeout ${url}`, 'TimeoutError')
      },
    ]
    for (const resposta of respostas) {
      globalThis.fetch = (async () => resposta()) as typeof fetch
      await pedir(url)
    }
    // pedidos que nem chegam ao GCS
    await pedir(`https://evil.example.com/${CPF}/${SERIAL}.pdf`)
    await pedir(signedPdfUrl(CPF, 'invoice', { bucket: 'outro-bucket' }))
    await pedir(
      signedPdfUrl(CPF, 'invoice', { date: new Date(Date.now() - 3_600_000) })
    )
    assert.ok(lines.length >= 5, `esperava os logs, achei ${lines.length}`)
    assertClean('proxy de PDF')
    const output = lines.join('\n')
    assert.ok(!output.includes(BUCKET), 'o log contém o bucket')
    assert.ok(
      !output.includes('evil.example.com'),
      'o log contém o host recebido'
    )
  })
})

describe('logs do BFF do CadMicro: em execução', () => {
  test('consulta por CPF bem-sucedida, com assinatura', async () => {
    harness.people = () =>
      rmi(200, { person: { cpf: CPF, name: NAME }, vehicles: [VEHICLE] })
    assert.equal(await pessoa(), 200)
    assertClean('pessoa 200')
  })

  test('falha ao assinar: o caminho do objeto não vai ao log', async () => {
    harness.signFails = true
    harness.people = () =>
      rmi(200, { person: { cpf: CPF, name: NAME }, vehicles: [VEHICLE] })
    assert.equal(await pessoa(), 200)
    assertClean('falha ao assinar')
  })

  test('CPF recusado ou inexistente, flag desligada e CPF inválido', async () => {
    harness.people = () => rmi(404, { error: `pessoa ${CPF} sem equipamento` })
    assert.equal(await pessoa(CPF_MASKED), 404)
    process.env.FEATURE_CADMICRO = 'false'
    assert.equal(await pessoa(), 404)
    process.env.FEATURE_CADMICRO = 'true'
    assert.equal(await pessoa('52998224724'), 400)
    assertClean('pessoa 4xx')
  })

  test('erros do RMI com o corpo cheio de dados pessoais', async () => {
    for (const status of [400, 401, 403, 429, 500, 503, 504]) {
      harness.people = () =>
        rmi(status, {
          error: `${NAME} ${CPF} ${SERIAL} ${objectUrl(CPF, 'serial', `${UUID_A}.png`)}`,
        })
      harness.vehicles = () =>
        rmi(status, { error: `serial_number=${SERIAL} ${NAME}` })
      await pessoa()
      await serie()
    }
    assert.ok(lines.length > 0, 'esperava ao menos um log de falha')
    assertClean('erros do RMI')
  })

  test('resposta inválida do RMI (texto no lugar do JSON)', async () => {
    harness.people = () => rmi(200, `<html>${NAME} ${CPF}</html>`)
    harness.vehicles = () => rmi(200, `<html>${SERIAL}</html>`)
    assert.equal(await pessoa(), 502)
    assert.equal(await serie(), 502)
    assert.ok(lines.length > 0)
    assertClean('resposta inválida')
  })

  test('exceções cuja mensagem traz CPF, nº de série ou URL', async () => {
    const leaky = (kind: 'type' | 'timeout' | 'plain') => () => {
      const message = `GET /mobilidade/inspection/people/${CPF}?serial_number=${SERIAL} ${NAME} ${objectUrl(CPF, 'serial', `${UUID_A}.png`)}`
      if (kind === 'timeout') throw new DOMException(message, 'TimeoutError')
      if (kind === 'type') throw new TypeError(message)
      throw new Error(message)
    }
    for (const kind of ['type', 'timeout', 'plain'] as const) {
      harness.people = leaky(kind)
      harness.vehicles = leaky(kind)
      await pessoa()
      await serie()
    }
    assert.ok(
      lines.length >= 6,
      `esperava os logs das exceções, achei ${lines.length}`
    )
    assertClean('exceções')
  })

  test('consulta por nº de série bem-sucedida e com número inválido', async () => {
    harness.vehicles = () =>
      rmi(200, {
        serial_number_normalized: 'AB123XYZ',
        alert: { level: 'high' },
        records: [
          {
            vehicle_id: 'v1',
            serial_number: SERIAL,
            owner: { cpf: CPF, name: NAME },
          },
        ],
        previous_records: [{ owner: { cpf: OWNER_CPF, name: NAME } }],
      })
    assert.equal(await serie(), 200)
    assert.equal(await serie('AB'), 400)
    assertClean('série')
  })

  test('o que é registrado é só mensagem fixa e status ou nome do erro', async () => {
    harness.people = () => rmi(503, { error: NAME })
    await pessoa()
    harness.people = () => {
      throw new TypeError(`fetch failed ${CPF}`)
    }
    await pessoa()
    assert.equal(lines.length, 2)
    assert.match(
      lines[0],
      /^CadMicro: consulta de pessoa recusada pelo RMI \{ status: 503 \}$/
    )
    assert.match(
      lines[1],
      /^CadMicro: falha ao consultar pessoa \{ error: 'TypeError' \}$/
    )
  })
})
