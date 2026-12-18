import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import {
  CPF,
  OWNER_CPF,
  registerBffHooks,
  resetHarness,
  rmi,
} from './support/bff-harness.ts'

// CadMicro: BFF da consulta por nº de série. Busca exata; o RMI normaliza o
// número. Não assina arquivos (a lista não mostra imagens).

registerBffHooks()
const harness = resetHarness()
const { GET } = await import('../equipamentos/route.ts')

const ORIGINAL_FLAG = process.env.FEATURE_CADMICRO
const ORIGINAL_MOCK = process.env.CADMICRO_MOCK_DATA
const originalConsole = { ...console }

function setFlag(value: string | undefined): void {
  if (value === undefined)
    Reflect.deleteProperty(process.env, 'FEATURE_CADMICRO')
  else process.env.FEATURE_CADMICRO = value
}

function setMock(value: string | undefined): void {
  if (value === undefined)
    Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  else process.env.CADMICRO_MOCK_DATA = value
}

beforeEach(() => {
  resetHarness()
  setFlag('true')
  setMock(undefined)
  console.warn = () => {}
  console.error = () => {}
})

afterEach(() => {
  setFlag(ORIGINAL_FLAG)
  setMock(ORIGINAL_MOCK)
  console.warn = originalConsole.warn
  console.error = originalConsole.error
})

async function call(query: string | null) {
  const url = new URL('http://localhost/api/cadmicro/equipamentos')
  if (query !== null) url.searchParams.set('serie', query)
  const response = await GET(new Request(url))
  const text = await response.text()
  return { response, text, body: text ? JSON.parse(text) : null }
}

const SERIAL_RESPONSE = {
  serial_number_normalized: 'AB123XYZ',
  alert: {
    level: 'high',
    active_records: 2,
    distinct_owners: 2,
    low_confidence: false,
  },
  records: [
    {
      vehicle_id: 'v1',
      display_name: 'Bike',
      brand_name: 'Caloi',
      model_name: 'E-Vibe',
      serial_number: 'AB-123-XYZ',
      registration_number: 'RJ-E-000001',
      created_at: '2026-01-01T00:00:00Z',
      first_registered: true,
      owner: {
        cpf: OWNER_CPF,
        name: 'Beto',
        phone: '(21) 99999-0000',
        email: '',
      },
      conductors_count: 1,
    },
  ],
  previous_records: [
    {
      brand_name: 'Caloi',
      model_name: 'E-Vibe',
      owner: { cpf: CPF, name: 'Ana' },
      deleted_at: '2025-06-01T00:00:00Z',
    },
  ],
  truncated: false,
}

describe('GET /api/cadmicro/equipamentos', () => {
  test('flag desligada: 404 sem chamar o RMI', async () => {
    for (const value of [undefined, '', 'false', 'TRUE']) {
      setFlag(value)
      const { response, body } = await call('AB-123-XYZ')
      assert.equal(response.status, 404, String(value))
      assert.deepEqual(body, { error: 'Recurso não encontrado.' })
      assert.equal(response.headers.get('cache-control'), 'no-store')
    }
    assert.equal(harness.calls.length, 0)
  })

  test('nº de série ausente ou inválido: 400 sem chamar o RMI', async () => {
    for (const serie of [
      null,
      '',
      '   ',
      'AB1',
      'A'.repeat(41),
      'AB 123',
      'AB_123',
      '----',
      'AÇ123',
      "AB'123",
    ]) {
      const { response, body } = await call(serie)
      assert.equal(response.status, 400, JSON.stringify(serie))
      assert.deepEqual(body, { error: 'Número de série inválido.' })
    }
    assert.equal(harness.calls.length, 0)
  })

  test('número válido: vai ao RMI sem os espaços das pontas, com timeout', async () => {
    harness.vehicles = () => rmi(200, SERIAL_RESPONSE)
    const { response } = await call('  ab-123-xyz  ')
    assert.equal(response.status, 200)
    const [rmiCall] = harness.calls
    assert.equal(rmiCall.fn, 'vehicles')
    assert.equal(rmiCall.arg, 'ab-123-xyz')
    assert.ok(rmiCall.options?.signal instanceof AbortSignal)
  })

  test('devolve alerta, registros e histórico em tipos estritos, com no-store', async () => {
    harness.vehicles = () => rmi(200, SERIAL_RESPONSE)
    const { response, body } = await call('AB-123-XYZ')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(body.serialNormalized, 'AB123XYZ')
    assert.deepEqual(body.alert, {
      level: 'high',
      activeRecords: 2,
      distinctOwners: 2,
      lowConfidence: false,
    })
    assert.equal(body.records[0].vehicleId, 'v1')
    assert.equal(body.records[0].owner.name, 'Beto')
    assert.equal(body.records[0].firstRegistered, true)
    assert.equal(body.previousRecords[0].owner.cpf, CPF)
    assert.equal(body.truncated, false)
  })

  test('número sem cadastro: 200 com listas vazias e nível "none"', async () => {
    harness.vehicles = () =>
      rmi(200, { alert: { level: 'none' }, records: [], previous_records: [] })
    const { response, body } = await call('ZZ-0000-ZZ')
    assert.equal(response.status, 200)
    assert.equal(body.alert.level, 'none')
    assert.deepEqual(body.records, [])
    assert.deepEqual(body.previousRecords, [])
  })

  test('não assina arquivos nem cria cliente do GCS', async () => {
    harness.vehicles = () => rmi(200, SERIAL_RESPONSE)
    await call('AB-123-XYZ')
    assert.equal(harness.storageOptions.length, 0)
    assert.equal(harness.signed.length, 0)
  })

  const cases: [number, number, string][] = [
    [400, 400, 'Número de série inválido.'],
    [401, 401, 'Sessão expirada. Entre novamente.'],
    [403, 403, 'Você não tem permissão para consultar o CadMicro.'],
    [
      503,
      503,
      'Serviço de autorização indisponível. Tente de novo em instantes.',
    ],
    [504, 504, 'A consulta demorou demais. Tente de novo.'],
    [
      404,
      502,
      'Não foi possível consultar o cadastro. Tente de novo em instantes.',
    ],
    [
      500,
      502,
      'Não foi possível consultar o cadastro. Tente de novo em instantes.',
    ],
  ]
  for (const [upstream, expectedStatus, message] of cases) {
    test(`RMI ${upstream} vira ${expectedStatus} em português, sem repassar o texto do RMI`, async () => {
      harness.vehicles = () =>
        rmi(upstream, { error: 'serial AB-123-XYZ não encontrado' })
      const { response, body, text } = await call('AB-123-XYZ')
      assert.equal(response.status, expectedStatus)
      assert.deepEqual(body, { error: message })
      assert.doesNotMatch(text, /AB-123-XYZ/)
    })
  }

  test('corpo 200 que não é objeto: 502', async () => {
    for (const data of ['Bad Gateway', null, 42]) {
      harness.vehicles = () => rmi(200, data)
      const { response } = await call('AB-123-XYZ')
      assert.equal(response.status, 502, JSON.stringify(data))
    }
  })

  test('timeout: 504; erro de rede: 502 sem a mensagem original', async () => {
    harness.vehicles = () => {
      throw new DOMException('timeout', 'TimeoutError')
    }
    assert.equal((await call('AB-123-XYZ')).response.status, 504)

    harness.vehicles = () => {
      throw new TypeError('fetch failed: serial_number=AB-123-XYZ')
    }
    const { response, text } = await call('AB-123-XYZ')
    assert.equal(response.status, 502)
    assert.doesNotMatch(text, /AB-123-XYZ|fetch failed/)
  })
})

describe('GET /api/cadmicro/equipamentos: CADMICRO_MOCK_DATA', () => {
  test('mock ligado: devolve alerta high sem chamar o RMI', async () => {
    setMock('true')
    const { response, body } = await call('DUP-HIGH-01')
    assert.equal(response.status, 200)
    assert.equal(body.alert.level, 'high')
    assert.equal(body.alert.activeRecords, 2)
    assert.equal(body.alert.distinctOwners, 2)
    assert.equal(body.records.length, 2)
    assert.equal(harness.calls.length, 0)
  })

  test('mock ligado: série desconhecida → lista vazia e none', async () => {
    setMock('true')
    const { response, body } = await call('EMPTY-999')
    assert.equal(response.status, 200)
    assert.equal(body.alert.level, 'none')
    assert.deepEqual(body.records, [])
    assert.equal(harness.calls.length, 0)
  })

  test('mock ligado: 0000 traz lowConfidence', async () => {
    setMock('true')
    const { response, body } = await call('0000')
    assert.equal(response.status, 200)
    assert.equal(body.alert.lowConfidence, true)
    assert.equal(harness.calls.length, 0)
  })
})
