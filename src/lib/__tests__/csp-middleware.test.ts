import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// DEV-1072: as respostas HTML saíam sem Content-Security-Policy. O middleware
// real é chamado com o Heimdall e o Keycloak substituídos por um fetch
// sintético: toda resposta de página leva a CSP com um nonce novo, e as
// respostas que seguem para a renderização repassam o nonce e a política à
// requisição (é de lá que o Next carimba o nonce nos scripts dele).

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
process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL =
  'https://keycloak.invalid/realms/teste/protocol/openid-connect'
process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID = 'portal-teste'
process.env.IDENTIDADE_CARIOCA_CLIENT_SECRET = 'segredo-de-teste'
process.env.NEXT_PUBLIC_GOVBR_BASE_URL = 'https://govbr.invalid/'

const { NextRequest } = await import('next/server')
const { middleware } = await import('../../middleware.ts')
const { resetHeimdallUserServerCache } = await import(
  '../heimdall-user-cache.ts'
)

function base64Url(value: string): string {
  return Buffer.from(value).toString('base64url')
}

function makeToken(sub: string, expiresInSeconds = 3600): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64Url(
    JSON.stringify({
      sub,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    })
  )
  return `${header}.${payload}.assinatura`
}

const rolesByToken = new Map<string, string[]>()
const originalFetch = globalThis.fetch
const originalWarn = console.warn
const originalLog = console.log
const ORIGINAL_FLAG = process.env.FEATURE_COURSES_DASHBOARD

beforeEach(() => {
  resetHeimdallUserServerCache()
  rolesByToken.clear()
  console.warn = () => {}
  console.log = () => {}
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const authorization = new Headers(init?.headers).get('authorization')
    const roles = rolesByToken.get(authorization?.replace(/^Bearer /, '') ?? '')
    if (!roles) {
      return new Response('indisponível', { status: 503 })
    }
    return Response.json({ id: 1, roles })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
  console.warn = originalWarn
  console.log = originalLog
  if (ORIGINAL_FLAG === undefined) {
    Reflect.deleteProperty(process.env, 'FEATURE_COURSES_DASHBOARD')
  } else {
    process.env.FEATURE_COURSES_DASHBOARD = ORIGINAL_FLAG
  }
})

async function visit(
  path: string,
  options: { token?: string; headers?: Record<string, string> } = {}
): Promise<Response> {
  const headers = new Headers(options.headers)
  if (options.token) headers.set('cookie', `access_token=${options.token}`)
  const response = await middleware(
    new NextRequest(`http://localhost${path}`, { headers })
  )
  assert.ok(response, `middleware não respondeu para ${path}`)
  return response
}

async function visitAs(path: string, roles: string[]): Promise<Response> {
  const token = makeToken(`usuario-${roles.join('-')}`)
  rolesByToken.set(token, roles)
  return await visit(path, { token })
}

function nonceOf(policy: string | null): string {
  const match = policy?.match(
    /script-src [^;]*'nonce-([A-Za-z0-9+/_-]+={0,2})'/
  )
  assert.ok(match, `CSP sem nonce em script-src: ${policy}`)
  return match[1]
}

/**
 * O que o middleware repassa à renderização: `NextResponse.next({ request })`
 * guarda os cabeçalhos da requisição em `x-middleware-request-*`.
 */
function forwardedRequestHeader(
  response: Response,
  name: string
): string | null {
  return response.headers.get(`x-middleware-request-${name}`)
}

function assertCarriesCsp(response: Response, label: string): string {
  const policy = response.headers.get('content-security-policy')
  assert.ok(policy, `${label}: sem Content-Security-Policy`)
  assert.ok(!response.headers.has('content-security-policy-report-only'), label)
  return nonceOf(policy)
}

function assertPassesNonceToRender(response: Response, label: string): void {
  const nonce = assertCarriesCsp(response, label)
  assert.equal(response.headers.get('x-middleware-next'), '1', label)
  assert.equal(forwardedRequestHeader(response, 'x-nonce'), nonce, label)
  assert.equal(
    forwardedRequestHeader(response, 'content-security-policy'),
    response.headers.get('content-security-policy'),
    label
  )
  const overridden = (
    response.headers.get('x-middleware-override-headers') ?? ''
  ).split(',')
  assert.ok(overridden.includes('x-nonce'), label)
  assert.ok(overridden.includes('content-security-policy'), label)
}

describe('middleware: Content-Security-Policy nas páginas (DEV-1072)', () => {
  test('página pública sem sessão leva a CSP e repassa o nonce à renderização', async () => {
    const response = await visit('/login-error')

    assertPassesNonceToRender(response, '/login-error')
  })

  test('página protegida com o papel certo leva a CSP e repassa o nonce', async () => {
    const response = await visitAs('/gorio/courses', ['admin'])

    assertPassesNonceToRender(response, '/gorio/courses')
  })

  test('cada requisição tem um nonce novo', async () => {
    const nonces = new Set<string>()
    for (let i = 0; i < 25; i++) {
      nonces.add(assertCarriesCsp(await visit('/login-error'), 'nonce novo'))
    }

    assert.equal(nonces.size, 25)
  })

  test('cabeçalhos x-nonce e Content-Security-Policy mandados pelo cliente são descartados', async () => {
    const response = await visit('/login-error', {
      headers: {
        'x-nonce': 'forjado',
        'content-security-policy': "script-src 'nonce-forjado'",
      },
    })

    const nonce = assertCarriesCsp(response, 'cabeçalho forjado')
    assert.notEqual(nonce, 'forjado')
    assert.equal(forwardedRequestHeader(response, 'x-nonce'), nonce)
    assert.ok(
      !forwardedRequestHeader(response, 'content-security-policy')?.includes(
        'forjado'
      )
    )
  })

  test('a política da resposta: script só com nonce, origens do ambiente no frame-src', async () => {
    const policy =
      (await visit('/login-error')).headers.get('content-security-policy') ?? ''

    assert.match(
      policy,
      /script-src 'self' 'nonce-[^']+' 'strict-dynamic'(;|$)/
    )
    assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/)
    assert.match(
      policy,
      /frame-src 'self' https:\/\/\*\.acesso\.gov\.br https:\/\/govbr\.invalid https:\/\/keycloak\.invalid(;|$)/
    )
    assert.match(policy, /frame-ancestors 'self'/)
    assert.match(policy, /object-src 'none'/)
  })

  test('o 404 respondido pelo middleware também leva a CSP', async () => {
    process.env.FEATURE_COURSES_DASHBOARD = 'false'

    const response = await visitAs('/gorio/courses/dashboard', ['admin'])

    assert.equal(response.status, 404)
    assertCarriesCsp(response, '404')
  })

  test('redirecionamentos de página (login e não autorizado) levam a CSP', async () => {
    const toLogin = await visit('/gorio/courses')
    assert.equal(toLogin.status, 307)
    assertCarriesCsp(toLogin, 'redirect para o Keycloak')

    const toUnauthorized = await visitAs('/gorio/courses', ['sem-papel'])
    assert.equal(toUnauthorized.status, 307)
    assertCarriesCsp(toUnauthorized, 'redirect para /unauthorized')
  })

  test('token expirado com refresh válido vira 307 com os cookies novos e a CSP', async () => {
    const now = Math.floor(Date.now() / 1000)
    const novoAccess = makeToken('usuario-renovado', 600)
    const novoRefresh = `${base64Url('{"alg":"none"}')}.${base64Url(
      JSON.stringify({ sub: 'u', exp: now + 86_400 })
    )}.sig`
    const refreshAtual = `${base64Url('{"alg":"none"}')}.${base64Url(
      JSON.stringify({ exp: now + 86_400 })
    )}.sig`
    globalThis.fetch = mock.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: novoAccess,
            refresh_token: novoRefresh,
            expires_in: 600,
            refresh_expires_in: 86_400,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const expirado = makeToken('usuario-expirado', -60)

    for (const path of ['/gorio/courses', '/description']) {
      const response = await middleware(
        new NextRequest(`http://localhost${path}`, {
          headers: {
            cookie: `access_token=${expirado}; refresh_token=${refreshAtual}`,
          },
        })
      )

      assert.ok(response, path)
      assert.equal(response.status, 307, path)
      assert.equal(
        response.headers.get('location'),
        `http://localhost${path}`,
        path
      )
      assertCarriesCsp(response, `${path} com refresh`)
      assert.equal(response.headers.get('x-middleware-next'), null, path)
      assert.equal(response.cookies.get('access_token')?.value, novoAccess)
      assert.equal(response.cookies.get('refresh_token')?.value, novoRefresh)
    }
  })

  test('token expirado sem refresh possível: o logout SSO é um redirecionamento, sem página', async () => {
    globalThis.fetch = mock.fn(
      async () => new Response('{"error":"invalid_grant"}', { status: 400 })
    )
    const response = await visit('/gorio/courses', {
      token: makeToken('usuario-expirado', -60),
    })

    assert.equal(response.status, 303)
    assert.equal(response.headers.get('x-middleware-next'), null)
  })
})

describe('middleware: rotas de API ficam sem CSP (resposta JSON)', () => {
  test('rota pública', async () => {
    const response = await visit('/api/health')

    assert.equal(response.headers.get('x-middleware-next'), '1')
    assert.equal(response.headers.get('content-security-policy'), null)
    assert.equal(forwardedRequestHeader(response, 'x-nonce'), null)
  })

  test('401 sem sessão', async () => {
    const response = await visit('/api/courses')

    assert.equal(response.status, 401)
    assert.equal(response.headers.get('content-security-policy'), null)
  })
})
