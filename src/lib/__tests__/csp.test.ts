import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  buildContentSecurityPolicy,
  generateNonce,
  originOf,
  readCspOptions,
} from '../csp.ts'

// DEV-1072: as respostas HTML do portal levam uma Content-Security-Policy com
// nonce por requisição. A política tem de fechar o script inline sem nonce e
// liberar só as origens que o portal usa.

// O mesmo formato que o Next aceita ao extrair o nonce do cabeçalho
// (next/dist/server/app-render/get-script-nonce-from-header)
const NEXT_NONCE_SOURCE = /^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/

const STAGING = {
  development: false,
  identidadeCarioca:
    'https://id-staging.rio.gov.br/realms/rio/protocol/openid-connect',
  govbr: 'https://sso.staging.acesso.gov.br/',
} as const

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map(part => {
      const [name, ...sources] = part.trim().split(/\s+/)
      return [name, sources]
    })
  )
}

describe('generateNonce', () => {
  test('é base64 de 128 bits e o Next o aceita como nonce-source', () => {
    const nonce = generateNonce()

    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/)
    assert.match(`'nonce-${nonce}'`, NEXT_NONCE_SOURCE)
  })

  test('muda a cada chamada', () => {
    const nonces = new Set(Array.from({ length: 200 }, () => generateNonce()))

    assert.equal(nonces.size, 200)
  })
})

describe('buildContentSecurityPolicy', () => {
  test('script-src exige o nonce da requisição e nunca libera script inline', () => {
    const nonce = generateNonce()
    const policy = directives(buildContentSecurityPolicy(nonce, STAGING))
    const scriptSrc = policy.get('script-src') ?? []

    assert.deepEqual(scriptSrc, [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
    ])
    assert.ok(!scriptSrc.includes("'unsafe-inline'"))
    assert.ok(!scriptSrc.includes("'unsafe-eval'"))
  })

  test('só em desenvolvimento libera unsafe-eval (o React remonta erros com eval)', () => {
    const production = buildContentSecurityPolicy('abc', STAGING)
    const development = buildContentSecurityPolicy('abc', {
      ...STAGING,
      development: true,
    })

    assert.ok(!production.includes('unsafe-eval'))
    assert.ok(
      directives(development).get('script-src')?.includes("'unsafe-eval'")
    )
    assert.ok(!production.includes('ws:'))
  })

  test('fecha plugins, base e formulários e só aceita ser emoldurada pelo portal', () => {
    const policy = directives(buildContentSecurityPolicy('abc', STAGING))

    assert.deepEqual(policy.get('default-src'), ["'self'"])
    assert.deepEqual(policy.get('object-src'), ["'none'"])
    assert.deepEqual(policy.get('base-uri'), ["'self'"])
    assert.deepEqual(policy.get('form-action'), ["'self'"])
    assert.deepEqual(policy.get('frame-ancestors'), ["'self'"])
  })

  test('frame-src leva o Gov.br (o logout redireciona entre hosts dele) e o Keycloak, só a origem', () => {
    const policy = directives(buildContentSecurityPolicy('abc', STAGING))

    assert.deepEqual(policy.get('frame-src'), [
      "'self'",
      'https://*.acesso.gov.br',
      'https://id-staging.rio.gov.br',
    ])
  })

  test('o Keycloak vem do ambiente: produção usa o dele', () => {
    const policy = directives(
      buildContentSecurityPolicy('abc', {
        development: false,
        identidadeCarioca:
          'https://auth-idrio.apps.rio.gov.br/auth/realms/idrio_cidadao/protocol/openid-connect',
        govbr: 'https://sso.acesso.gov.br/',
      })
    )

    assert.deepEqual(policy.get('frame-src'), [
      "'self'",
      'https://*.acesso.gov.br',
      'https://auth-idrio.apps.rio.gov.br',
    ])
  })

  test('Gov.br fora do domínio acesso.gov.br entra pela origem do ambiente', () => {
    const policy = directives(
      buildContentSecurityPolicy('abc', {
        development: false,
        identidadeCarioca: STAGING.identidadeCarioca,
        govbr: 'https://sso.teste.invalid/',
      })
    )

    assert.deepEqual(policy.get('frame-src'), [
      "'self'",
      'https://*.acesso.gov.br',
      'https://sso.teste.invalid',
      'https://id-staging.rio.gov.br',
    ])
  })

  test('ambiente sem Gov.br, vazio ou inválido não vira origem nem quebra a política', () => {
    for (const govbr of [undefined, '', '   ', 'sem-esquema', 'javascript:1']) {
      const policy = directives(
        buildContentSecurityPolicy('abc', {
          development: false,
          identidadeCarioca: STAGING.identidadeCarioca,
          govbr,
        })
      )

      assert.deepEqual(
        policy.get('frame-src'),
        ["'self'", 'https://*.acesso.gov.br', 'https://id-staging.rio.gov.br'],
        String(govbr)
      )
    }
  })

  test('Keycloak igual ao Gov.br de outro domínio entra uma vez', () => {
    const policy = directives(
      buildContentSecurityPolicy('abc', {
        development: false,
        identidadeCarioca: 'https://sso.teste.invalid/a',
        govbr: 'https://sso.teste.invalid/b',
      })
    )

    assert.deepEqual(policy.get('frame-src'), [
      "'self'",
      'https://*.acesso.gov.br',
      'https://sso.teste.invalid',
    ])
  })

  test('imagens e upload assinado: o GCS, sem curinga nem https: aberto', () => {
    const policy = directives(buildContentSecurityPolicy('abc', STAGING))

    assert.ok(policy.get('img-src')?.includes('https://storage.googleapis.com'))
    assert.ok(policy.get('img-src')?.includes('blob:'))
    assert.deepEqual(policy.get('connect-src'), [
      "'self'",
      'https://storage.googleapis.com',
    ])
    for (const [name, sources] of policy) {
      // `*` sozinho (qualquer origem); o `https://*.acesso.gov.br` é outra coisa
      assert.ok(!sources.includes('*'), name)
      assert.ok(!sources.includes('https:'), name)
      assert.ok(!sources.includes('http:'), name)
    }
  })

  test('é um cabeçalho de uma linha, sem ponto e vírgula sobrando', () => {
    const policy = buildContentSecurityPolicy('abc', STAGING)

    assert.ok(!policy.includes('\n'))
    assert.ok(!policy.endsWith(';'))
    assert.ok(!policy.includes(';;'))
  })
})

describe('originOf', () => {
  test('devolve só a origem', () => {
    assert.equal(
      originOf('https://id-staging.rio.gov.br/realms/rio?x=1#y'),
      'https://id-staging.rio.gov.br'
    )
    assert.equal(originOf('http://localhost:3000/a'), 'http://localhost:3000')
  })

  test('URL ausente, vazia ou sem origem vira null', () => {
    for (const value of [undefined, '', ' ', 'nada', 'data:text/plain,x']) {
      assert.equal(originOf(value), null, String(value))
    }
  })
})

describe('readCspOptions', () => {
  test('lê as origens do ambiente', () => {
    const before = {
      keycloak: process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL,
      govbr: process.env.NEXT_PUBLIC_GOVBR_BASE_URL,
    }
    process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL =
      'https://keycloak.invalid/realms/teste'
    process.env.NEXT_PUBLIC_GOVBR_BASE_URL = 'https://govbr.invalid/'
    try {
      const options = readCspOptions()

      assert.equal(
        options.identidadeCarioca,
        'https://keycloak.invalid/realms/teste'
      )
      assert.equal(options.govbr, 'https://govbr.invalid/')
      assert.equal(options.development, process.env.NODE_ENV === 'development')
    } finally {
      for (const [name, value] of [
        ['NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL', before.keycloak],
        ['NEXT_PUBLIC_GOVBR_BASE_URL', before.govbr],
      ] as const) {
        if (value === undefined) Reflect.deleteProperty(process.env, name)
        else process.env[name] = value
      }
    }
  })
})
