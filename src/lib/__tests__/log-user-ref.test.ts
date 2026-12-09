import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, test } from 'node:test'
import {
  ANONYMOUS_USER_REF,
  getLogUserRef,
  redactCpfForLog,
  redactPathForLog,
} from '../log-user-ref.ts'

// Resolve o alias `@/` (tsconfig paths) para os imports de route-permissions.ts
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = new URL(`../../${specifier.slice(2)}.ts`, import.meta.url)
      return nextResolve(target.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { describeRouteForLog, hasRouteAccess } = await import(
  '../route-permissions.ts'
)

// CPFs sintéticos (dígitos verificadores válidos, sem titular real)
const CPF_A = '52998224725'
const CPF_B = '11144477735'
const CPF_A_PONTUADO = '529.982.247-25'

function base64Url(value: string): string {
  return Buffer.from(value).toString('base64url')
}

function makeToken(payload: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  return `${header}.${base64Url(JSON.stringify(payload))}.assinatura`
}

describe('getLogUserRef', () => {
  test('não contém o CPF do token', async () => {
    const token = makeToken({
      sub: CPF_A,
      preferred_username: CPF_A,
      cpf: CPF_A,
    })

    const ref = await getLogUserRef(token)

    assert.match(ref, /^u-[0-9a-f]{12}$/)
    assert.ok(!ref.includes(CPF_A))
    assert.ok(!ref.includes(CPF_A.slice(0, 6)))
  })

  test('é estável para o mesmo usuário no mesmo processo', async () => {
    const token = makeToken({ sub: CPF_A, exp: 1 })
    const otherTokenSameUser = makeToken({ sub: CPF_A, exp: 2 })

    assert.equal(
      await getLogUserRef(token),
      await getLogUserRef(otherTokenSameUser)
    )
  })

  test('distingue usuários diferentes', async () => {
    const refA = await getLogUserRef(makeToken({ preferred_username: CPF_A }))
    const refB = await getLogUserRef(makeToken({ preferred_username: CPF_B }))

    assert.notEqual(refA, refB)
  })

  test('não é um hash sem chave do CPF', async () => {
    const ref = await getLogUserRef(makeToken({ sub: CPF_A }))
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(CPF_A)
    )
    const plainHash = Buffer.from(digest).toString('hex')

    assert.ok(!plainHash.startsWith(ref.slice(2)))
  })

  test('token ausente, malformado ou sem identificador vira anônimo', async () => {
    assert.equal(await getLogUserRef(undefined), ANONYMOUS_USER_REF)
    assert.equal(await getLogUserRef(''), ANONYMOUS_USER_REF)
    assert.equal(await getLogUserRef('sem-pontos'), ANONYMOUS_USER_REF)
    assert.equal(await getLogUserRef('a.%%%.c'), ANONYMOUS_USER_REF)
    assert.equal(
      await getLogUserRef(`a.${base64Url('[1,2]')}.c`),
      ANONYMOUS_USER_REF
    )
    assert.equal(
      await getLogUserRef(makeToken({ name: 'Fulano' })),
      ANONYMOUS_USER_REF
    )
  })
})

describe('redactCpfForLog', () => {
  test('mascara CPF com e sem pontuação', () => {
    const text = `usuário ${CPF_A} e 111.444.777-35 não encontrados`

    const redacted = redactCpfForLog(text)

    assert.equal(
      redacted,
      'usuário [cpf omitido] e [cpf omitido] não encontrados'
    )
  })

  test('corta textos longos', () => {
    assert.equal(redactCpfForLog('x'.repeat(2000)).length, 500)
  })
})

describe('redactPathForLog', () => {
  test('mascara o CPF do caminho, com e sem pontuação', () => {
    assert.equal(
      redactPathForLog(`/gorio/banco-curriculos/${CPF_A}`),
      '/gorio/banco-curriculos/[cpf omitido]'
    )
    assert.equal(
      redactPathForLog(`/gorio/banco-curriculos/${CPF_A_PONTUADO}`),
      '/gorio/banco-curriculos/[cpf omitido]'
    )
  })

  test('mascara o CPF escrito com percent-encoding', () => {
    // O pathname do Next chega sem decodificar: %2D é o hífen e %35 o dígito 5
    assert.equal(
      redactPathForLog('/ficha/529.982.247%2D25'),
      '/ficha/[cpf omitido]'
    )
    assert.equal(
      redactPathForLog('/ficha/%35%32998224725'),
      '/ficha/[cpf omitido]'
    )
  })

  test('não deixa caractere de controle decodificado chegar ao log', () => {
    const redacted = redactPathForLog('/rota%0A[u-falso]%0D%00fim')

    assert.ok(!/\p{Cc}/u.test(redacted))
    assert.ok(redacted.startsWith('/rota'))
    assert.ok(redacted.endsWith('fim'))
  })

  test('percent-encoding inválido não quebra o log', () => {
    assert.equal(redactPathForLog('/rota/%E0%A4%A'), '/rota/%E0%A4%A')
    assert.equal(
      redactPathForLog(`/rota/%ZZ/${CPF_A}`),
      '/rota/%ZZ/[cpf omitido]'
    )
  })

  test('corta caminhos longos', () => {
    assert.equal(redactPathForLog(`/${'x'.repeat(2000)}`).length, 500)
  })
})

describe('hasRouteAccess', () => {
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  }
  let lines: string[] = []

  beforeEach(() => {
    lines = []
    const capture = (...args: unknown[]) => {
      lines.push(args.map(arg => JSON.stringify(arg) ?? String(arg)).join(' '))
    }
    console.log = capture
    console.warn = capture
    console.error = capture
  })

  afterEach(() => {
    console.log = original.log
    console.warn = original.warn
    console.error = original.error
  })

  test('acesso concedido não gera log', () => {
    assert.equal(hasRouteAccess('/', ['admin'], 'u-abc'), true)
    assert.equal(
      hasRouteAccess('/heimdall/users', ['superadmin'], 'u-abc'),
      true
    )

    assert.deepEqual(lines, [])
  })

  test('acesso negado continua negado e loga só a referência opaca', () => {
    const ref = 'u-0123456789ab'

    assert.equal(hasRouteAccess('/heimdall', ['go:admin'], ref), false)
    assert.equal(hasRouteAccess('/heimdall/users', ['go:admin'], ref), false)
    assert.equal(hasRouteAccess('/rota-inexistente', ['admin'], ref), false)
    assert.equal(hasRouteAccess('/', [], ref), false)
    assert.equal(hasRouteAccess('/', null, ref), false)

    assert.equal(lines.length, 5)
    for (const line of lines) {
      assert.ok(line.includes(ref))
      assert.ok(!line.includes('go:admin'), 'roles do usuário não vão ao log')
    }
  })

  // DEV-1043: a ficha do Banco de Currículos leva o CPF do candidato no
  // caminho (/gorio/banco-curriculos/[cpf]); o log da negação nunca o repete
  const ficha = `/gorio/banco-curriculos/${CPF_A}`
  const fichaPontuada = `/gorio/banco-curriculos/${CPF_A_PONTUADO}`
  const fichaCodificada = '/gorio/banco-curriculos/529.982.247%2D25'
  const fichaDigitoCodificado = '/gorio/banco-curriculos/%35%32998224725'

  function assertSemCpf(output: string[]): void {
    for (const line of output) {
      assert.ok(!line.includes(CPF_A), `CPF no log: ${line}`)
      assert.ok(!line.includes(CPF_A_PONTUADO), `CPF no log: ${line}`)
      assert.ok(!line.includes('529.982'), `CPF no log: ${line}`)
      assert.ok(!line.includes('998224'), `CPF no log: ${line}`)
    }
  }

  test('ficha de candidato negada: o log leva o padrão da rota, nunca o CPF', () => {
    const ref = 'u-0123456789ab'
    const casos: Array<[string, string[] | null | undefined]> = [
      [ficha, ['go:cursos:editor']],
      [ficha, null],
      [ficha, undefined],
      [ficha, []],
      [fichaPontuada, ['go:cursos:editor']],
      [fichaCodificada, null],
      [fichaDigitoCodificado, ['go:cursos:editor']],
    ]

    for (const [rota, papeis] of casos) {
      lines = []

      assert.equal(hasRouteAccess(rota, papeis, ref), false, rota)
      assert.equal(lines.length, 1, rota)
      assertSemCpf(lines)
      assert.ok(lines[0].includes('/gorio/banco-curriculos/*'), lines[0])
      assert.ok(lines[0].includes(ref), lines[0])
    }
  })

  test('ficha de candidato negada sem referência do usuário também não leva o CPF', () => {
    // protected-route.tsx chama hasRouteAccess no navegador, sem userRef
    assert.equal(hasRouteAccess(ficha, ['go:cursos:editor']), false)
    assert.equal(hasRouteAccess(ficha, null), false)

    assert.equal(lines.length, 2)
    assertSemCpf(lines)
  })

  test('ficha de candidato: quem tem o papel continua entrando, sem log', () => {
    for (const papel of [
      'admin',
      'superadmin',
      'go:admin',
      'go:curriculos:admin',
      'go:curriculos:editor',
    ]) {
      assert.equal(hasRouteAccess(ficha, [papel], 'u-abc'), true, papel)
      assert.equal(hasRouteAccess(fichaPontuada, [papel], 'u-abc'), true, papel)
    }
    assert.deepEqual(lines, [])
  })

  test('rota sem regra: o log leva o caminho com o CPF mascarado', () => {
    for (const rota of [
      `/rota-inexistente/${CPF_A}`,
      `/rota-inexistente/${CPF_A_PONTUADO}`,
      '/rota-inexistente/529.982.247%2D25',
      '/rota-inexistente/%35%32998224725',
    ]) {
      lines = []

      assert.equal(hasRouteAccess(rota, ['admin'], 'u-abc'), false, rota)
      assert.equal(lines.length, 1, rota)
      assertSemCpf(lines)
      assert.ok(lines[0].includes('No permission rule found'), lines[0])
      assert.ok(lines[0].includes('/rota-inexistente/[cpf omitido]'), lines[0])
    }
  })

  test('rota exata e curinga negadas logam só o padrão da regra', () => {
    hasRouteAccess('/heimdall', ['go:admin'], 'u-abc')
    hasRouteAccess('/heimdall/users/52998224725', ['go:admin'], 'u-abc')

    assert.equal(lines.length, 2)
    assertSemCpf(lines)
    assert.ok(lines[0].includes('/heimdall'), lines[0])
    assert.ok(!lines[0].includes('/heimdall/*'), lines[0])
    assert.ok(lines[1].includes('/heimdall/*'), lines[1])
    assert.ok(!lines[1].includes('/users/'), lines[1])
  })
})

describe('describeRouteForLog', () => {
  test('rota com regra vira o padrão da regra', () => {
    assert.equal(describeRouteForLog('/heimdall'), '/heimdall')
    assert.equal(
      describeRouteForLog(`/gorio/banco-curriculos/${CPF_A}`),
      '/gorio/banco-curriculos/*'
    )
    assert.equal(
      describeRouteForLog('/gorio/banco-curriculos/529.982.247%2D25'),
      '/gorio/banco-curriculos/*'
    )
  })

  test('rota sem regra vira o caminho com o CPF mascarado', () => {
    assert.equal(
      describeRouteForLog(`/rota-inexistente/${CPF_A}`),
      '/rota-inexistente/[cpf omitido]'
    )
  })
})
