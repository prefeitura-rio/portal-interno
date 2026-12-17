import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// CadMicro: com a flag de runtime FEATURE_CADMICRO desligada, o middleware
// responde 404 a /cadmicro e /cadmicro/{cpf} para todos os papéis, depois do
// RBAC (quem não tem o papel continua indo para /unauthorized). O middleware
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
const { isPageDisabledByFeatureFlag } = await import('../feature-flags.ts')
const { resetHeimdallUserServerCache } = await import(
  '../heimdall-user-cache.ts'
)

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

const rolesByToken = new Map<string, string[]>()
const originalFetch = globalThis.fetch
const originalWarn = console.warn
const ORIGINAL_FLAG = process.env.FEATURE_CADMICRO

function setFlag(value: string | undefined): void {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, 'FEATURE_CADMICRO')
  } else {
    process.env.FEATURE_CADMICRO = value
  }
}

beforeEach(() => {
  resetHeimdallUserServerCache()
  rolesByToken.clear()
  console.warn = () => {}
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
  setFlag(ORIGINAL_FLAG)
})

async function navigate(path: string, roles: string[]): Promise<Response> {
  const token = makeToken(`usuario-${roles.join('-')}`)
  rolesByToken.set(token, roles)
  const request = new NextRequest(`http://localhost${path}`, {
    headers: { cookie: `access_token=${token}` },
  })
  const response = await middleware(request)
  assert.ok(response, `middleware não respondeu para ${path}`)
  return response
}

function passedThrough(response: Response): boolean {
  return response.headers.get('x-middleware-next') === '1'
}

// Caminho do Location de um redirecionamento (o host do teste não importa)
function locationPath(response: Response): string | null {
  const location = response.headers.get('location')
  return location ? new URL(location, 'http://localhost').pathname : null
}

// CPF sintético válido (nunca de uma pessoa real)
const CPF = '52998224725'
const CADMICRO_ROLES = [
  'admin',
  'superadmin',
  'cadmicro:admin',
  'cadmicro:editor',
]
const CADMICRO_PATHS = ['/cadmicro', `/cadmicro/${CPF}`]

describe('middleware: CadMicro atrás da flag (FEATURE_CADMICRO)', () => {
  for (const value of [undefined, 'false', 'TRUE']) {
    test(`flag ${JSON.stringify(value ?? null)}: 404 nas páginas para os papéis da rota, inclusive admins`, async () => {
      setFlag(value)
      for (const path of CADMICRO_PATHS) {
        for (const role of CADMICRO_ROLES) {
          const response = await navigate(path, [role])
          assert.equal(response.status, 404, `${role} ${path}`)
          assert.equal(passedThrough(response), false, `${role} ${path}`)
          assert.match(await response.text(), /Página não encontrada/, role)
        }
      }
    })
  }

  test('flag desligada: o 404 não vaza o CPF da rota', async () => {
    setFlag('false')
    const response = await navigate(`/cadmicro/${CPF}`, ['cadmicro:editor'])
    assert.doesNotMatch(await response.text(), new RegExp(CPF))
  })

  test('flag desligada: sem o papel, segue o RBAC (307 para /unauthorized)', async () => {
    setFlag('false')
    for (const path of CADMICRO_PATHS) {
      for (const role of [
        'go:admin',
        'go:curriculos:admin',
        'busca:services:admin',
      ]) {
        const response = await navigate(path, [role])
        assert.equal(response.status, 307, `${role} ${path}`)
        assert.match(response.headers.get('location') ?? '', /\/unauthorized$/)
      }
    }
  })

  test('flag desligada: a Dashboard de Capacitações e as outras telas seguem abertas', async () => {
    setFlag('false')
    for (const path of ['/', '/account', '/gorio/banco-curriculos']) {
      const response = await navigate(path, ['admin'])
      assert.equal(passedThrough(response), true, path)
    }
  })

  test('flag "true": as páginas voltam, só para os papéis da rota', async () => {
    setFlag('true')
    for (const path of CADMICRO_PATHS) {
      for (const role of CADMICRO_ROLES) {
        assert.equal(
          passedThrough(await navigate(path, [role])),
          true,
          `${role} ${path}`
        )
      }
      const denied = await navigate(path, ['go:admin'])
      assert.equal(denied.status, 307, path)
    }
  })

  test('quem só tem cadmicro:* entra na home (indo para o CadMicro) e em Minha conta, sem cair em /unauthorized', async () => {
    setFlag('true')
    for (const role of ['cadmicro:admin', 'cadmicro:editor']) {
      // A rota / aceita o papel (o login termina nela): o RBAC deixa passar e a
      // home segue para o CadMicro
      const home = await navigate('/', [role])
      assert.equal(home.status, 307, role)
      assert.equal(locationPath(home), '/cadmicro', role)
      assert.equal(
        passedThrough(await navigate('/account', [role])),
        true,
        role
      )
    }
  })

  test('cadmicro:* não abre as telas dos outros módulos', async () => {
    setFlag('true')
    for (const path of [
      '/gorio/courses',
      '/gorio/banco-curriculos',
      '/servicos-municipais/servicos',
      '/heimdall',
    ]) {
      const response = await navigate(path, ['cadmicro:editor'])
      assert.equal(response.status, 307, path)
    }
  })

  test('isPageDisabledByFeatureFlag casa /cadmicro e as subrotas, mas não /cadmicroX', () => {
    setFlag('false')
    for (const path of ['/cadmicro', '/cadmicro/', `/cadmicro/${CPF}`]) {
      assert.equal(isPageDisabledByFeatureFlag(path), true, path)
    }
    for (const path of ['/cadmicroX', '/cadmicro-x', '/', '/gorio/courses']) {
      assert.equal(isPageDisabledByFeatureFlag(path), false, path)
    }
    setFlag('true')
    assert.equal(isPageDisabledByFeatureFlag('/cadmicro'), false)
    assert.equal(isPageDisabledByFeatureFlag(`/cadmicro/${CPF}`), false)
  })
})

// Quem só tem cadmicro:* não vê o Dashboard no menu: a home o leva direto ao
// CadMicro, com 307 do próprio middleware (antes de renderizar e sem outra ida
// ao Heimdall). Um `redirect()` na página sairia em streaming, com status 200.
describe('middleware: home (/) de quem só tem CadMicro', () => {
  const CADMICRO_ONLY = ['cadmicro:admin', 'cadmicro:editor']

  test('flag ligada: / responde 307 para /cadmicro', async () => {
    setFlag('true')
    for (const roles of [
      ['cadmicro:admin'],
      ['cadmicro:editor'],
      ['cadmicro:admin', 'cadmicro:editor'],
    ]) {
      const response = await navigate('/', roles)
      assert.equal(response.status, 307, roles.join())
      assert.equal(locationPath(response), '/cadmicro', roles.join())
      assert.equal(passedThrough(response), false, roles.join())
    }
  })

  test('o redirecionamento descarta a query e carrega a CSP das respostas de página', async () => {
    setFlag('true')
    const response = await navigate('/?utm_source=email&x=1', [
      'cadmicro:editor',
    ])
    assert.equal(response.status, 307)
    const location = new URL(response.headers.get('location') ?? '')
    assert.equal(location.pathname, '/cadmicro')
    assert.equal(location.search, '')
    assert.equal(location.host, 'localhost')
    assert.ok(response.headers.get('content-security-policy'))
  })

  test('o destino abre para esses papéis: sem laço de redirecionamento', async () => {
    setFlag('true')
    for (const role of CADMICRO_ONLY) {
      const response = await navigate('/cadmicro', [role])
      assert.equal(passedThrough(response), true, role)
    }
  })

  test('papel desconhecido somado a cadmicro:* não conta como outro módulo', async () => {
    setFlag('true')
    const response = await navigate('/', ['cadmicro:editor', 'viewer'])
    assert.equal(response.status, 307)
    assert.equal(locationPath(response), '/cadmicro')
  })

  for (const value of [undefined, 'false', 'TRUE']) {
    test(`flag ${JSON.stringify(value ?? null)}: / abre normal para cadmicro:* (RBAC liberado, sem redirecionar)`, async () => {
      setFlag(value)
      for (const role of CADMICRO_ONLY) {
        const response = await navigate('/', [role])
        assert.equal(passedThrough(response), true, role)
        assert.equal(response.headers.get('location'), null, role)
      }
    })
  }

  test('quem vê o Dashboard não é redirecionado, nem com cadmicro:* somado', async () => {
    setFlag('true')
    for (const roles of [
      ['admin'],
      ['superadmin'],
      ['go:admin'],
      ['go:cursos:editor'],
      ['go:curriculos:editor'],
      ['busca:services:editor'],
      ['cadmicro:editor', 'go:cursos:editor'],
      ['cadmicro:admin', 'admin'],
    ]) {
      const response = await navigate('/', roles)
      assert.equal(passedThrough(response), true, roles.join())
      assert.equal(response.headers.get('location'), null, roles.join())
    }
  })

  test('só a home é redirecionada: Minha conta e as outras rotas ficam como estão', async () => {
    setFlag('true')
    assert.equal(
      passedThrough(await navigate('/account', ['cadmicro:editor'])),
      true
    )
    // outro módulo continua negado pelo RBAC, e não vai para o CadMicro
    const denied = await navigate('/gorio/courses', ['cadmicro:editor'])
    assert.equal(denied.status, 307)
    assert.equal(locationPath(denied), '/unauthorized')
  })

  test('sem papéis (ou Heimdall fora do ar), segue /unauthorized: nunca o CadMicro', async () => {
    setFlag('true')
    const response = await navigate('/', [])
    assert.equal(response.status, 307)
    assert.equal(locationPath(response), '/unauthorized')
  })
})
