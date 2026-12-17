import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Vida do cookie = maior exp entre access e refresh (v1: access de 6 h;
// v2: refresh de 1 dia). Página com access vencido vira 307. API encaminha
// o access novo no Cookie da request. Rede não faz logout SSO.

const SRC_ROOT = new URL('../../', import.meta.url)
const NEXT_HEADERS_STUB = 'stub:session-refresh-headers'

const refreshRouteCookies: { jar: Map<string, string> } = {
  jar: new Map(),
}
;(globalThis as Record<string, unknown>).__sessionRefreshCookies =
  refreshRouteCookies

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/headers') {
      return { url: NEXT_HEADERS_STUB, shortCircuit: true }
    }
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
  load(url, context, nextLoad) {
    if (url === NEXT_HEADERS_STUB) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export async function cookies() {
            const jar = globalThis.__sessionRefreshCookies.jar
            return {
              get(name) {
                return jar.has(name) ? { name, value: jar.get(name) } : undefined
              },
            }
          }
        `,
      }
    }
    return nextLoad(url, context)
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
const { POST } = await import('../../app/api/auth/refresh/route.ts')
const {
  accessNeedsRefresh,
  refreshAccessToken,
  refreshStillValid,
  sessionCookieMaxAge,
} = await import('../token-refresh.ts')

const originalFetch = globalThis.fetch
const originalError = console.error

function jwt(exp: number): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ exp })}.sig`
}

function tokenResponse(accessExp: number, refreshExp: number): Response {
  return new Response(
    JSON.stringify({
      access_token: jwt(accessExp),
      refresh_token: jwt(refreshExp),
      expires_in: 300,
      refresh_expires_in: 86_400,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

beforeEach(() => {
  console.error = () => {}
})

afterEach(() => {
  globalThis.fetch = originalFetch
  console.error = originalError
})

describe('maxAge do cookie de sessão', () => {
  const now = 1_700_000_000

  test('v1: o access de 6 h é maior que o refresh de 30 min', () => {
    assert.equal(
      sessionCookieMaxAge(jwt(now + 21_600), jwt(now + 1_800), now),
      21_600
    )
  })

  test('v2: o refresh de 1 dia é maior que o access de 5 min', () => {
    assert.equal(
      sessionCookieMaxAge(jwt(now + 300), jwt(now + 86_400), now),
      86_400
    )
  })

  test('sem exp legível, o cookie vive um dia', () => {
    assert.equal(sessionCookieMaxAge(undefined, undefined, now), 86_400)
    assert.equal(sessionCookieMaxAge('opaco', 'tambem-opaco', now), 86_400)
  })
})

describe('quando renovar', () => {
  const now = 1_700_000_000

  test('folga de 60 s e refresh só vale com exp no futuro', () => {
    assert.equal(accessNeedsRefresh(jwt(now + 61), now), false)
    assert.equal(accessNeedsRefresh(jwt(now + 60), now), true)
    assert.equal(accessNeedsRefresh(undefined, now), true)
    assert.equal(accessNeedsRefresh('opaco', now), true)
    assert.equal(refreshStillValid(jwt(now + 1), now), true)
    assert.equal(refreshStillValid(jwt(now), now), false)
    assert.equal(refreshStillValid('opaco', now), false)
  })
})

describe('middleware renova a sessão', () => {
  test('access ainda fora da folga não chama o Keycloak, mesmo com refresh opaco', async () => {
    let calls = 0
    globalThis.fetch = mock.fn(async () => {
      calls += 1
      return new Response('nope', { status: 500 })
    })
    const now = Math.floor(Date.now() / 1000)
    const response = await middleware(
      new NextRequest('http://localhost/description', {
        headers: {
          cookie: `access_token=${jwt(now + 600)}; refresh_token=opaco`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.headers.get('x-middleware-next'), '1')
    assert.equal(calls, 0)
  })

  test('sem access e com refresh válido: 307 na mesma URL, não o login', async () => {
    const now = Math.floor(Date.now() / 1000)
    globalThis.fetch = mock.fn(async () =>
      tokenResponse(now + 300, now + 86_400)
    )
    const response = await middleware(
      new NextRequest('http://localhost/gorio/courses', {
        headers: { cookie: `refresh_token=${jwt(now + 86_400)}` },
      })
    )
    assert.ok(response)
    assert.equal(response.status, 307)
    assert.equal(
      response.headers.get('location'),
      'http://localhost/gorio/courses'
    )
    assert.equal(response.cookies.get('access_token')?.value, jwt(now + 300))
    const maxAge = response.cookies.get('refresh_token')?.maxAge ?? 0
    assert.ok(maxAge > 80_000, `maxAge ${maxAge} deveria seguir o refresh`)
  })

  test('access vencido com refresh válido vira 307 e o cookie vive o refresh', async () => {
    const now = Math.floor(Date.now() / 1000)
    globalThis.fetch = mock.fn(async () =>
      tokenResponse(now + 300, now + 86_400)
    )
    const response = await middleware(
      new NextRequest('http://localhost/gorio/courses', {
        headers: {
          cookie: `access_token=${jwt(now - 10)}; refresh_token=${jwt(now + 86_400)}`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.status, 307)
    assert.equal(response.cookies.get('access_token')?.value, jwt(now + 300))
    const maxAge = response.cookies.get('access_token')?.maxAge ?? 0
    assert.ok(maxAge > 80_000, `maxAge ${maxAge}`)
  })

  test('rede ou 5xx com access vencido responde 503 e não faz logout', async () => {
    const now = Math.floor(Date.now() / 1000)
    globalThis.fetch = mock.fn(async () => {
      throw new Error('rede')
    })
    const response = await middleware(
      new NextRequest('http://localhost/gorio/courses', {
        headers: {
          cookie: `access_token=${jwt(now - 10)}; refresh_token=${jwt(now + 86_400)}`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('location'), null)
    assert.equal(response.headers.getSetCookie().length, 0)
  })

  test('access na folga mas ainda aceito segue quando o Keycloak falha na rede', async () => {
    const now = Math.floor(Date.now() / 1000)
    globalThis.fetch = mock.fn(
      async () => new Response('down', { status: 503 })
    )
    const response = await middleware(
      new NextRequest('http://localhost/description', {
        headers: {
          cookie: `access_token=${jwt(now + 30)}; refresh_token=${jwt(now + 86_400)}`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('x-middleware-next'), '1')
    assert.equal(response.headers.get('location'), null)
  })
})

describe('API encaminha o access renovado', () => {
  test('/api/me/secretarias recebe o Cookie novo e o browser recebe o Set-Cookie', async () => {
    const now = Math.floor(Date.now() / 1000)
    const novoAccess = jwt(now + 300)
    globalThis.fetch = mock.fn(async () =>
      tokenResponse(now + 300, now + 86_400)
    )
    const response = await middleware(
      new NextRequest('http://localhost/api/me/secretarias', {
        headers: {
          cookie: `oauth_state=abc; access_token=${jwt(now - 10)}; refresh_token=${jwt(now + 86_400)}`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.headers.get('x-middleware-next'), '1')
    const forwarded = response.headers.get('x-middleware-request-cookie') ?? ''
    assert.ok(forwarded.includes('oauth_state=abc'), forwarded)
    assert.ok(forwarded.includes(`access_token=${novoAccess}`), forwarded)
    assert.equal(forwarded.includes(`access_token=${jwt(now - 10)}`), false)
    assert.equal(response.cookies.get('access_token')?.value, novoAccess)
  })

  test('access vencido e Keycloak fora: 503 em JSON, sem apagar cookie', async () => {
    const now = Math.floor(Date.now() / 1000)
    globalThis.fetch = mock.fn(
      async () => new Response('down', { status: 503 })
    )
    const response = await middleware(
      new NextRequest('http://localhost/api/me/secretarias', {
        headers: {
          cookie: `access_token=${jwt(now - 10)}; refresh_token=${jwt(now + 86_400)}`,
        },
      })
    )
    assert.ok(response)
    assert.equal(response.status, 503)
    assert.equal(response.headers.getSetCookie().length, 0)
    assert.deepEqual(await response.json(), {
      error: 'Token refresh unavailable',
    })
  })

  test('access fora da folga não chama o Keycloak', async () => {
    let calls = 0
    globalThis.fetch = mock.fn(async () => {
      calls += 1
      return new Response('nope', { status: 500 })
    })
    const now = Math.floor(Date.now() / 1000)
    const response = await middleware(
      new NextRequest('http://localhost/api/me/secretarias', {
        headers: { cookie: `access_token=${jwt(now + 600)}` },
      })
    )
    assert.ok(response)
    assert.equal(response.headers.get('x-middleware-next'), '1')
    assert.equal(calls, 0)
  })
})

describe('POST /api/auth/refresh', () => {
  test('access fora da folga não chama o Keycloak nem desloga, mesmo com refresh opaco', async () => {
    const now = Math.floor(Date.now() / 1000)
    let calls = 0
    globalThis.fetch = mock.fn(async () => {
      calls += 1
      return new Response('nope', { status: 500 })
    })
    refreshRouteCookies.jar = new Map([
      ['access_token', jwt(now + 21_600)],
      ['refresh_token', 'opaco'],
    ])

    const response = await POST()
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { success: true, refreshed: false })
    assert.equal(calls, 0)
  })

  test('access vencido sem refresh JWT responde 401', async () => {
    const now = Math.floor(Date.now() / 1000)
    refreshRouteCookies.jar = new Map([
      ['access_token', jwt(now - 10)],
      ['refresh_token', 'opaco'],
    ])

    const response = await POST()
    assert.equal(response.status, 401)
    assert.equal((await response.json()).success, false)
  })
})

describe('single-flight', () => {
  test('duas renovações do mesmo refresh chamam o Keycloak uma vez', async () => {
    const now = Math.floor(Date.now() / 1000)
    let calls = 0
    globalThis.fetch = mock.fn(async () => {
      calls += 1
      await new Promise(resolve => setTimeout(resolve, 20))
      return tokenResponse(now + 300, now + 86_400)
    })
    const refresh = jwt(now + 86_400)
    const [first, second] = await Promise.all([
      refreshAccessToken(refresh),
      refreshAccessToken(refresh),
    ])
    assert.equal(calls, 1)
    assert.equal(first.success, true)
    assert.equal(second.accessToken, first.accessToken)
  })
})
