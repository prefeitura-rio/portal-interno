import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// DEV-1043: a ficha do Banco de Currículos leva o CPF do candidato no caminho
// (/gorio/banco-curriculos/[cpf]). Quando o middleware nega a página (sem
// papel, Heimdall recusando o token ou fora do ar), o log nunca repete o CPF
// (regra de docs/agents/02-auth.md, a mesma das rotas de API). O middleware
// real é chamado com o Heimdall substituído por um fetch sintético.

const SRC_ROOT = new URL('../../', import.meta.url)

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context)
    }
    if (specifier.startsWith('@/')) {
      const target = new URL(`${specifier.slice(2)}.ts`, SRC_ROOT)
      return nextResolve(target.href, context)
    }
    if (
      specifier.startsWith('.') &&
      !/\.[cm]?[jt]s$/.test(specifier) &&
      context.parentURL?.startsWith(SRC_ROOT.href)
    ) {
      for (const suffix of ['.ts', '/index.ts']) {
        const target = new URL(`${specifier}${suffix}`, context.parentURL)
        if (existsSync(fileURLToPath(target))) {
          return nextResolve(target.href, context)
        }
      }
    }
    return nextResolve(specifier, context)
  },
})

process.env.HEIMDALL_BASE_API_URL = 'https://heimdall.test/'

const { NextRequest } = await import('next/server')
const { middleware } = await import('../../middleware.ts')
const { resetHeimdallUserServerCache } = await import(
  '../heimdall-user-cache.ts'
)

// CPF sintético (dígitos verificadores válidos, sem titular real)
const CPF = '52998224725'
const CPF_PONTUADO = '529.982.247-25'

function base64Url(value: string): string {
  return Buffer.from(value).toString('base64url')
}

function makeToken(sub: string): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64Url(
    JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })
  )
  return `${header}.${payload}.assinatura`
}

type Heimdall =
  | { kind: 'roles'; roles: string[] }
  | { kind: 'status'; status: number }
  | { kind: 'offline' }

const original = {
  fetch: globalThis.fetch,
  log: console.log,
  warn: console.warn,
  error: console.error,
}
let heimdall: Heimdall = { kind: 'roles', roles: [] }
let lines: string[] = []

beforeEach(() => {
  resetHeimdallUserServerCache()
  lines = []
  const capture = (...args: unknown[]) => {
    lines.push(args.map(arg => JSON.stringify(arg) ?? String(arg)).join(' '))
  }
  console.log = capture
  console.warn = capture
  console.error = capture
  globalThis.fetch = (async () => {
    if (heimdall.kind === 'offline') {
      throw new TypeError('fetch failed')
    }
    if (heimdall.kind === 'status') {
      return new Response('indisponível', { status: heimdall.status })
    }
    return Response.json({ id: 1, roles: heimdall.roles })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = original.fetch
  console.log = original.log
  console.warn = original.warn
  console.error = original.error
})

async function navigate(path: string, scenario: Heimdall): Promise<Response> {
  heimdall = scenario
  const token = makeToken(`usuario-${Math.random()}`)
  const request = new NextRequest(`http://localhost${path}`, {
    headers: { cookie: `access_token=${token}` },
  })
  const response = await middleware(request)
  assert.ok(response, `middleware não respondeu para ${path}`)
  return response
}

function assertSemCpf(): void {
  assert.ok(lines.length > 0, 'a negação precisa deixar um log')
  for (const line of lines) {
    assert.ok(!line.includes(CPF), `CPF no log: ${line}`)
    assert.ok(!line.includes(CPF_PONTUADO), `CPF no log: ${line}`)
    assert.ok(!line.includes('529.982'), `CPF no log: ${line}`)
    assert.ok(!line.includes('998224'), `CPF no log: ${line}`)
  }
}

function assertNegado(response: Response): void {
  assert.equal(response.status, 307)
  const location = new URL(response.headers.get('location') ?? '')
  assert.equal(location.pathname, '/unauthorized')
}

const CAMINHOS_DA_FICHA = [
  `/gorio/banco-curriculos/${CPF}`,
  `/gorio/banco-curriculos/${CPF_PONTUADO}`,
  '/gorio/banco-curriculos/529.982.247%2D25',
  '/gorio/banco-curriculos/%35%32998224725',
  `/gorio/banco-curriculos/${CPF}?aba=candidaturas`,
]

describe('middleware: página negada não loga o CPF do caminho (DEV-1043)', () => {
  test('sem papel do Banco de Currículos (Editor — Cursos)', async () => {
    for (const path of CAMINHOS_DA_FICHA) {
      lines = []
      const response = await navigate(path, {
        kind: 'roles',
        roles: ['go:cursos:editor'],
      })

      assertNegado(response)
      assertSemCpf()
      assert.ok(
        lines.some(line => line.includes('/gorio/banco-curriculos/*')),
        'o log leva o padrão da rota'
      )
    }
  })

  test('Heimdall recusando o token', async () => {
    for (const status of [401, 403]) {
      lines = []
      const response = await navigate(`/gorio/banco-curriculos/${CPF}`, {
        kind: 'status',
        status,
      })

      assertNegado(response)
      assertSemCpf()
    }
  })

  test('Heimdall fora do ar: nem quem tem o papel grava o CPF', async () => {
    for (const scenario of [
      { kind: 'status', status: 503 },
      { kind: 'offline' },
    ] as const) {
      lines = []
      const response = await navigate(
        `/gorio/banco-curriculos/${CPF}`,
        scenario
      )

      assertNegado(response)
      assertSemCpf()
    }
  })

  test('rota sem regra com CPF no caminho: o log leva o CPF mascarado', async () => {
    const response = await navigate(`/gorio/ficha-antiga/${CPF}`, {
      kind: 'roles',
      roles: ['admin'],
    })

    assertNegado(response)
    assertSemCpf()
    assert.ok(
      lines.some(line => line.includes('/gorio/ficha-antiga/[cpf omitido]'))
    )
  })

  test('quem tem o papel continua abrindo a ficha, sem log de negação', async () => {
    for (const role of [
      'go:curriculos:editor',
      'go:curriculos:admin',
      'go:admin',
      'admin',
    ]) {
      lines = []
      const response = await navigate(`/gorio/banco-curriculos/${CPF}`, {
        kind: 'roles',
        roles: [role],
      })

      assert.equal(response.headers.get('x-middleware-next'), '1', role)
      assert.deepEqual(lines, [], role)
    }
  })
})
