import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, test } from 'node:test'

// CadMicro: a busca é sempre exata. CPF completo e válido, ou nº de série
// completo (4 a 40 caracteres: letras, dígitos e hífen), como o RMI valida.

const SRC_ROOT = new URL('../../', import.meta.url)

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = new URL(`${specifier.slice(2)}.ts`, SRC_ROOT)
      return nextResolve(target.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  parseCpf,
  parseSerialNumber,
  normalizeSerialNumber,
  sanitizeSerialInput,
  parseVinculo,
  parseModo,
  filterByVinculo,
  shouldRetryCadmicroQuery,
  CADMICRO_VINCULOS,
  CADMICRO_VINCULO_LABELS,
} = await import('../cadmicro-params.ts')

// CPFs sintéticos (dígitos verificadores válidos, sem titular real)
const CPF = '52998224725'

describe('parseCpf', () => {
  test('CPF válido, com ou sem máscara, volta só com os dígitos', () => {
    assert.equal(parseCpf(CPF), CPF)
    assert.equal(parseCpf('529.982.247-25'), CPF)
    assert.equal(parseCpf(' 529.982.247-25 '), CPF)
    assert.equal(parseCpf('111.444.777-35'), '11144477735')
  })

  test('dígito verificador errado', () => {
    assert.equal(parseCpf('52998224724'), null)
    assert.equal(parseCpf('52998224735'), null)
    assert.equal(parseCpf('529.982.247-26'), null)
  })

  test('incompleto, longo demais ou vazio (não existe busca parcial)', () => {
    for (const value of ['', '5299822472', '529.982', '529982247250', '1']) {
      assert.equal(parseCpf(value), null, value)
    }
  })

  test('CPF de dígitos repetidos', () => {
    for (let digit = 0; digit <= 9; digit++) {
      assert.equal(parseCpf(String(digit).repeat(11)), null, String(digit))
    }
  })

  test('letras e símbolos no meio do CPF não são ignorados', () => {
    for (const value of [
      'abc52998224725',
      '529.982.247-25xyz',
      '529 982 247 25',
      '529/982/247-25',
      '529982247\n25',
      '../52998224725',
    ]) {
      assert.equal(parseCpf(value), null, JSON.stringify(value))
    }
  })

  test('valor que não é texto', () => {
    for (const value of [undefined, null, 52998224725, {}, []]) {
      assert.equal(parseCpf(value), null, JSON.stringify(value))
    }
  })
})

describe('parseSerialNumber', () => {
  test('aceita de 4 a 40 caracteres entre letras, dígitos e hífen', () => {
    assert.equal(parseSerialNumber('AB12'), 'AB12')
    assert.equal(parseSerialNumber('ab-123-xyz'), 'ab-123-xyz')
    assert.equal(parseSerialNumber('9C2JC30'), '9C2JC30')
    assert.equal(parseSerialNumber('A'.repeat(40)), 'A'.repeat(40))
  })

  test('tira os espaços das pontas, como o RMI', () => {
    assert.equal(parseSerialNumber('  AB-123  '), 'AB-123')
  })

  test('menos de 4 e mais de 40 caracteres', () => {
    for (const value of ['', 'A', 'AB1', '   AB1   ', 'A'.repeat(41)]) {
      assert.equal(parseSerialNumber(value), null, JSON.stringify(value))
    }
  })

  test('espaço no meio, símbolos e acentos', () => {
    for (const value of [
      'AB 123',
      'AB_123',
      'AB.123',
      'AB/123',
      'AB*123',
      'AB123;',
      "AB'123",
      'AÇ123',
      'ÁB123',
      'AB\n123',
      'AB１２３',
    ]) {
      assert.equal(parseSerialNumber(value), null, JSON.stringify(value))
    }
  })

  test('só hífens não tem letra nem dígito', () => {
    assert.equal(parseSerialNumber('----'), null)
    assert.equal(parseSerialNumber('-----------'), null)
  })

  test('valor que não é texto', () => {
    for (const value of [undefined, null, 1234, {}, []]) {
      assert.equal(parseSerialNumber(value), null, JSON.stringify(value))
    }
  })
})

describe('normalizeSerialNumber', () => {
  test('maiúsculas e só A-Z e 0-9, como o RMI', () => {
    assert.equal(normalizeSerialNumber('ab-123'), 'AB123')
    assert.equal(normalizeSerialNumber('AB123'), 'AB123')
    assert.equal(normalizeSerialNumber(' ab-123-xyz '), 'AB123XYZ')
  })

  test('O/0 e I/1 não são unificados', () => {
    assert.notEqual(
      normalizeSerialNumber('AB-O1'),
      normalizeSerialNumber('AB-01')
    )
    assert.notEqual(
      normalizeSerialNumber('AB-I1'),
      normalizeSerialNumber('AB-11')
    )
  })
})

describe('sanitizeSerialInput', () => {
  test('mantém só letras, dígitos e hífen e corta em 40', () => {
    assert.equal(sanitizeSerialInput('ab 12_3.4*-x'), 'ab1234-x')
    assert.equal(sanitizeSerialInput('A'.repeat(50)), 'A'.repeat(40))
    assert.equal(sanitizeSerialInput(''), '')
  })
})

describe('parseVinculo e parseModo', () => {
  test('vínculos válidos', () => {
    for (const value of CADMICRO_VINCULOS) {
      assert.equal(parseVinculo(value), value)
      assert.ok(CADMICRO_VINCULO_LABELS[value])
    }
  })

  test('vínculo inválido ou ausente volta para "todos"', () => {
    for (const value of [undefined, null, '', 'owner', 'TODOS', 'x', 1]) {
      assert.equal(parseVinculo(value), 'todos', String(value))
    }
  })

  test('modo inválido ou ausente volta para "cpf"', () => {
    assert.equal(parseModo('serie'), 'serie')
    assert.equal(parseModo('cpf'), 'cpf')
    for (const value of [undefined, null, '', 'nome', 'SERIE', 1]) {
      assert.equal(parseModo(value), 'cpf', String(value))
    }
  })

  test('rótulos dos vínculos', () => {
    assert.deepEqual(CADMICRO_VINCULO_LABELS, {
      todos: 'Todos',
      proprietario: 'Proprietário',
      condutor: 'Condutor',
    })
  })
})

describe('filterByVinculo', () => {
  const vehicles = [
    { id: 'a', role: 'owner' as const },
    { id: 'b', role: 'conductor' as const },
    { id: 'c', role: 'owner' as const },
  ]

  test('todos mantém tudo, sem alterar a lista original', () => {
    const result = filterByVinculo(vehicles, 'todos')
    assert.deepEqual(result, vehicles)
    assert.notEqual(result, vehicles)
  })

  test('proprietário e condutor restringem os equipamentos', () => {
    assert.deepEqual(
      filterByVinculo(vehicles, 'proprietario').map(v => v.id),
      ['a', 'c']
    )
    assert.deepEqual(
      filterByVinculo(vehicles, 'condutor').map(v => v.id),
      ['b']
    )
  })

  test('sem equipamento do vínculo, lista vazia', () => {
    assert.deepEqual(filterByVinculo([vehicles[0]], 'condutor'), [])
    assert.deepEqual(filterByVinculo([], 'proprietario'), [])
  })
})

describe('shouldRetryCadmicroQuery', () => {
  test('uma nova tentativa, só para erro de rede ou 5xx', () => {
    assert.equal(shouldRetryCadmicroQuery(0, null), true)
    assert.equal(shouldRetryCadmicroQuery(0, 500), true)
    assert.equal(shouldRetryCadmicroQuery(0, 503), true)
    assert.equal(shouldRetryCadmicroQuery(0, 504), true)
  })

  test('não repete 4xx: cada tentativa é uma leitura na auditoria', () => {
    for (const status of [400, 401, 403, 404, 429]) {
      assert.equal(shouldRetryCadmicroQuery(0, status), false, String(status))
    }
  })

  test('nunca mais de uma nova tentativa', () => {
    assert.equal(shouldRetryCadmicroQuery(1, null), false)
    assert.equal(shouldRetryCadmicroQuery(1, 503), false)
    assert.equal(shouldRetryCadmicroQuery(5, 500), false)
  })
})
