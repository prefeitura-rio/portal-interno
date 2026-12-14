import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// PREF-756: o logout do admin precisa encerrar a sessão SSO do Keycloak por
// navegação de topo, com id_token_hint só quando o emissor é o configurado.
// A falha de renovação vai para esse logout, não para uma tela em branco.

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

const { GET: ssoLogout } = await import(
  '../../app/api/auth/sso-logout/route.ts'
)
const { GET: ssoLogoutGovbr } = await import(
  '../../app/api/auth/sso-logout/govbr/route.ts'
)
const { GET: localLogout } = await import('../../app/api/auth/logout/route.ts')
const { evaluateSessionRenewal } = await import('../middleware-helpers.ts')
const { NextRequest } = await import('next/server.js')

const APP_ORIGIN = 'https://admin.portal.invalid'
const KEYCLOAK_BASE =
  'https://keycloak.invalid/realms/teste/protocol/openid-connect'
const ISSUER = 'https://keycloak.invalid/realms/teste'
const LOGIN_URL = `${APP_ORIGIN}/api/auth/login`
const CALLBACK_URL = `${APP_ORIGIN}/api/auth/callback/keycloak`
const GOVBR_BASE = 'https://sso.staging.acesso.gov.br/'

function syntheticIdToken(iss: string): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ iss })}.assinatura`
}

function jwtWithExp(offsetSeconds: number): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + offsetSeconds
  return `${encode({ alg: 'none' })}.${encode({ exp })}.sig`
}

function request(
  path: string,
  cookies: Record<string, string> = {},
  extraHeaders: Record<string, string> = {}
): InstanceType<typeof NextRequest> {
  const headers = new Headers(extraHeaders)
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  if (cookie) headers.set('cookie', cookie)
  return new NextRequest(new URL(path, APP_ORIGIN), { headers })
}

const sessionCookies = {
  access_token: 'access-sintetico',
  refresh_token: 'refresh-sintetico',
  heimdall_user: 'legado',
}

function assertCookiesCleared(response: Response, keepIdToken = false): void {
  const setCookie = response.headers.getSetCookie()
  for (const name of ['access_token', 'refresh_token', 'heimdall_user']) {
    const cookie = setCookie.find(value => value.startsWith(`${name}=`))
    assert.ok(cookie, `${name} deve ser apagado`)
    assert.match(cookie, new RegExp(`^${name}=;`))
    assert.match(cookie, /Max-Age=0/i)
    assert.match(cookie, /HttpOnly/i)
    assert.match(cookie, /SameSite=lax/i)
  }
  const idToken = setCookie.find(value => value.startsWith('id_token='))
  if (keepIdToken) {
    assert.equal(idToken, undefined)
  } else {
    assert.ok(idToken, 'id_token deve ser apagado')
    assert.match(idToken, /^id_token=;/)
  }
}

let originalFetch: typeof fetch
let originalEnv: NodeJS.ProcessEnv

beforeEach(() => {
  originalFetch = globalThis.fetch
  originalEnv = { ...process.env }
  process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL = KEYCLOAK_BASE
  process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID = 'portal-interno'
  process.env.IDENTIDADE_CARIOCA_CLIENT_SECRET = 'segredo-de-teste'
  process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_REDIRECT_URI = CALLBACK_URL
  process.env.NEXT_PUBLIC_GOVBR_BASE_URL = GOVBR_BASE
  globalThis.fetch = mock.fn(async () => new Response(null, { status: 204 }))
  mock.method(console, 'error', () => {})
  mock.method(console, 'log', () => {})
  mock.method(console, 'warn', () => {})
})

afterEach(() => {
  globalThis.fetch = originalFetch
  process.env = originalEnv
  mock.restoreAll()
})

describe('GET /api/auth/sso-logout (PREF-756)', () => {
  test('revoga o refresh, apaga os cookies e redireciona 303 ao logout do Keycloak com destino no login', async () => {
    const response = await ssoLogout(
      request('/api/auth/sso-logout', sessionCookies)
    )

    assert.equal(response.status, 303)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(location.origin + location.pathname, `${KEYCLOAK_BASE}/logout`)
    assert.equal(location.searchParams.get('client_id'), 'portal-interno')
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
    assert.equal(location.searchParams.has('id_token_hint'), false)
    assertCookiesCleared(response)

    const fetchMock = globalThis.fetch as ReturnType<typeof mock.fn>
    assert.equal(fetchMock.mock.calls.length, 1)
    const [url, init] = fetchMock.mock.calls[0].arguments as [
      string,
      RequestInit,
    ]
    assert.equal(url, `${KEYCLOAK_BASE}/logout`)
    assert.equal(init.method, 'POST')
    assert.equal(
      new URLSearchParams(String(init.body)).get('refresh_token'),
      'refresh-sintetico'
    )
  })

  test('com id_token do emissor configurado, envia id_token_hint', async () => {
    const idToken = syntheticIdToken(ISSUER)
    const response = await ssoLogout(
      request('/api/auth/sso-logout', { ...sessionCookies, id_token: idToken })
    )

    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(location.searchParams.get('id_token_hint'), idToken)
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
    assertCookiesCleared(response)
  })

  test('com id_token de outro emissor, não envia id_token_hint', async () => {
    const response = await ssoLogout(
      request('/api/auth/sso-logout', {
        ...sessionCookies,
        id_token: syntheticIdToken('https://auth-antigo.example/realms/velho'),
      })
    )

    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(location.searchParams.has('id_token_hint'), false)
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
  })

  test('com id_token malformado, não envia id_token_hint', async () => {
    for (const idToken of [
      'so-um-pedaco',
      'a.bm8tanNvbg.c',
      `a.${Buffer.from('{}').toString('base64url')}.c`,
    ]) {
      const response = await ssoLogout(
        request('/api/auth/sso-logout', {
          ...sessionCookies,
          id_token: idToken,
        })
      )
      assert.equal(
        new URL(response.headers.get('location') ?? '').searchParams.has(
          'id_token_hint'
        ),
        false,
        idToken
      )
    }
  })

  test('ignora a query string, mesmo com redirect externo', async () => {
    const response = await ssoLogout(
      request(
        '/api/auth/sso-logout?redirect=https://evil.example',
        sessionCookies
      )
    )

    const location = response.headers.get('location') ?? ''
    assert.equal(location.includes('evil.example'), false)
    assert.equal(
      new URL(location).searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
  })

  test('com o Keycloak indisponível no POST, ainda redireciona e apaga os cookies', async () => {
    globalThis.fetch = mock.fn(async () => {
      throw new Error('ECONNREFUSED')
    })

    const response = await ssoLogout(
      request('/api/auth/sso-logout', sessionCookies)
    )

    assert.equal(response.status, 303)
    assert.match(response.headers.get('location') ?? '', /\/logout/)
    assertCookiesCleared(response)
  })

  test('pré-carregamento não desloga', async () => {
    for (const [header, value] of [
      ['Sec-Purpose', 'prefetch'],
      ['Sec-Purpose', 'prefetch;prerender'],
      ['Purpose', 'prefetch'],
      ['X-Moz', 'prefetch'],
    ] as const) {
      const response = await ssoLogout(
        request('/api/auth/sso-logout', sessionCookies, { [header]: value })
      )
      assert.equal(response.status, 503, header)
      assert.equal(response.headers.get('location'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.getSetCookie().length, 0)
    }
    const fetchMock = globalThis.fetch as ReturnType<typeof mock.fn>
    assert.equal(fetchMock.mock.calls.length, 0)
  })
})

describe('GET /api/auth/sso-logout/govbr (PREF-756)', () => {
  test('o Keycloak segue para o logout do Gov.br, não para o login', async () => {
    const response = await ssoLogoutGovbr(
      request('/api/auth/sso-logout/govbr', sessionCookies)
    )

    assert.equal(response.status, 303)
    const location = new URL(response.headers.get('location') ?? '')
    const postLogout =
      location.searchParams.get('post_logout_redirect_uri') ?? ''
    assert.match(
      postLogout,
      /^https:\/\/sso\.staging\.acesso\.gov\.br\/logout\?/
    )
    assert.equal(postLogout.includes(LOGIN_URL), false)
    assertCookiesCleared(response)
  })

  test('sem Gov.br configurado, cai no login do admin', async () => {
    process.env.NEXT_PUBLIC_GOVBR_BASE_URL = ''

    const response = await ssoLogoutGovbr(
      request('/api/auth/sso-logout/govbr', sessionCookies)
    )

    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
  })
})

describe('logout pelo broker (NEXT_PUBLIC_IDENTIDADE_CARIOCA_BROKER_LOGOUT=true)', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BROKER_LOGOUT = 'true'
  })

  test('não revoga a sessão no servidor, para o Keycloak passar pelo Gov.br', async () => {
    await ssoLogout(request('/api/auth/sso-logout', sessionCookies))

    const fetchMock = globalThis.fetch as ReturnType<typeof mock.fn>
    assert.equal(fetchMock.mock.calls.length, 0)
  })

  test('redireciona 303 ao logout do Keycloak com id_token_hint e destino no login', async () => {
    const idToken = syntheticIdToken(ISSUER)

    const response = await ssoLogout(
      request('/api/auth/sso-logout', { ...sessionCookies, id_token: idToken })
    )

    assert.equal(response.status, 303)
    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(location.origin + location.pathname, `${KEYCLOAK_BASE}/logout`)
    assert.equal(location.searchParams.get('id_token_hint'), idToken)
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
    assertCookiesCleared(response)
  })

  test('a rota /govbr também vai ao login pelo Keycloak, sem logout direto do Gov.br', async () => {
    const response = await ssoLogoutGovbr(
      request('/api/auth/sso-logout/govbr', sessionCookies)
    )

    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(
      location.searchParams.get('post_logout_redirect_uri'),
      LOGIN_URL
    )
    const fetchMock = globalThis.fetch as ReturnType<typeof mock.fn>
    assert.equal(fetchMock.mock.calls.length, 0)
  })
})

describe('GET /api/auth/logout (PREF-756)', () => {
  test('responde 204, apaga a sessão local e conserva o id_token', async () => {
    const idToken = syntheticIdToken(ISSUER)
    const response = await localLogout(
      request('/api/auth/logout', { ...sessionCookies, id_token: idToken })
    )

    assert.equal(response.status, 204)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assertCookiesCleared(response, true)
  })

  test('pré-carregamento não apaga cookie', async () => {
    const response = await localLogout(
      request('/api/auth/logout', sessionCookies, { Purpose: 'prefetch' })
    )

    assert.equal(response.status, 503)
    assert.equal(response.headers.getSetCookie().length, 0)
  })
})

describe('falha de renovação no middleware (PREF-756)', () => {
  // DEV-980: o logout SSO é feito no próprio middleware, sem redirecionar ao
  // /api/auth/sso-logout. Numa navegação que começou em outra origem (link de
  // e-mail), o redirecionamento chegaria lá cross-site e levaria 403.
  for (const site of ['same-origin', 'cross-site', 'none']) {
    test(`refresh recusado (${site}) faz o logout SSO com o id_token como hint`, async () => {
      globalThis.fetch = mock.fn(
        async () =>
          new Response('{"error":"invalid_grant"}', {
            status: 400,
            headers: { 'content-type': 'application/json' },
          })
      )
      const idToken = syntheticIdToken(ISSUER)

      const renewal = await evaluateSessionRenewal(
        request(
          '/gorio',
          {
            access_token: jwtWithExp(-60),
            refresh_token: jwtWithExp(86_400),
            id_token: idToken,
          },
          { 'sec-fetch-site': site }
        )
      )

      assert.equal(renewal.action, 'dead')
      if (renewal.action !== 'dead') return
      const response = renewal.response

      assert.equal(response.status, 303)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const location = new URL(response.headers.get('location') ?? '')
      assert.equal(
        `${location.origin}${location.pathname}`,
        `${KEYCLOAK_BASE}/logout`
      )
      assert.equal(location.searchParams.get('id_token_hint'), idToken)
      assert.equal(
        location.searchParams.get('post_logout_redirect_uri'),
        LOGIN_URL
      )
      assertCookiesCleared(response)
    })
  }

  test('refresh recusado em pré-carregamento não apaga cookie', async () => {
    globalThis.fetch = mock.fn(
      async () => new Response('{"error":"invalid_grant"}', { status: 400 })
    )

    const renewal = await evaluateSessionRenewal(
      request(
        '/gorio',
        {
          access_token: jwtWithExp(-60),
          refresh_token: jwtWithExp(86_400),
        },
        { 'Sec-Purpose': 'prefetch' }
      )
    )

    assert.equal(renewal.action, 'dead')
    if (renewal.action !== 'dead') return
    const response = renewal.response

    assert.equal(response.status, 503)
    assert.equal(response.headers.getSetCookie().length, 0)
  })

  test('refresh bem-sucedido grava o id_token novo', async () => {
    const exp = Math.floor(Date.now() / 1000) + 600
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url')
    const access = `${encode({ alg: 'none' })}.${encode({ sub: 'u', exp })}.sig`
    const refresh = `${encode({ alg: 'none' })}.${encode({ sub: 'u', exp: exp + 1800 })}.sig`
    const idToken = syntheticIdToken(ISSUER)
    globalThis.fetch = mock.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: access,
            refresh_token: refresh,
            id_token: idToken,
            expires_in: 600,
            refresh_expires_in: 1800,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )

    const renewal = await evaluateSessionRenewal(
      request('/gorio', { refresh_token: jwtWithExp(86_400) })
    )

    assert.equal(renewal.action, 'redirect')
    if (renewal.action !== 'redirect') return
    const response = renewal.response
    assert.equal(response.status, 307)
    assert.equal(response.headers.get('location'), `${APP_ORIGIN}/gorio`)
    assert.equal(response.cookies.get('id_token')?.value, idToken)
    assert.equal(response.cookies.get('access_token')?.value, access)
  })
})
