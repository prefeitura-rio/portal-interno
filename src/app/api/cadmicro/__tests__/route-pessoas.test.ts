import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import {
  BUCKET,
  CPF,
  CPF_MASKED,
  OWNER_CPF,
  UUID_A,
  UUID_B,
  UUID_C,
  clearGcsEnv,
  objectUrl,
  params,
  registerBffHooks,
  resetHarness,
  rmi,
  setGcsEnv,
} from './support/bff-harness.ts'

// CadMicro: BFF da consulta por CPF. Chama o RMI (sintético aqui), valida cada
// URL de arquivo antes de assinar, assina a leitura (V4, 15 min) e troca as
// URLs cruas por `{ signedUrl, fileName, isPdf }`. A URL crua nunca sai.

registerBffHooks()
const harness = resetHarness()
const { GET } = await import('../pessoas/[cpf]/route.ts')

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
  setGcsEnv()
  console.warn = () => {}
  console.error = () => {}
})

afterEach(() => {
  setFlag(ORIGINAL_FLAG)
  setMock(ORIGINAL_MOCK)
  clearGcsEnv()
  console.warn = originalConsole.warn
  console.error = originalConsole.error
})

async function call(cpf: string = CPF) {
  const response = await GET(
    new Request(`http://localhost/api/cadmicro/pessoas/${cpf}`),
    params(cpf)
  )
  const text = await response.text()
  return { response, text, body: text ? JSON.parse(text) : null }
}

function ownerVehicle(overrides: Record<string, unknown> = {}) {
  return {
    id: 'veiculo-1',
    role: 'owner',
    display_name: 'Minha moto',
    vehicle_type: 'ciclomotor',
    brand_name: 'Honda',
    model_name: 'Biz 125',
    serial_number: '9C2JC30',
    registration_number: 'RJ-E-000001',
    has_invoice: true,
    serial_number_photo_url: objectUrl(CPF, 'serial', `${UUID_A}.png`),
    serial_number_photo_file_name: 'numero-serie.png',
    vehicle_photo_url: objectUrl(CPF, 'vehicle', `${UUID_B}.jpg`),
    invoice_photo_url: objectUrl(CPF, 'invoice', `${UUID_C}.pdf`),
    invoice_photo_file_name: 'nota.pdf',
    conductors: [{ cpf: OWNER_CPF, name: 'Beto' }],
    serial_alert: { level: 'high', active_records: 2 },
    ...overrides,
  }
}

function respondWith(
  vehicles: unknown[],
  person: unknown = { cpf: CPF, name: 'Ana Paula' }
) {
  harness.people = () => rmi(200, { person, vehicles })
}

describe('GET /api/cadmicro/pessoas/[cpf]: flag, validação e cache', () => {
  test('flag desligada: 404 sem chamar o RMI', async () => {
    for (const value of [undefined, '', 'false', 'TRUE', '1']) {
      setFlag(value)
      const { response, body } = await call()
      assert.equal(response.status, 404, String(value))
      assert.deepEqual(body, { error: 'Recurso não encontrado.' })
    }
    assert.equal(harness.calls.length, 0)
  })

  test('CPF inválido: 400 sem chamar o RMI', async () => {
    for (const cpf of [
      '123',
      '52998224724',
      '00000000000',
      'abc',
      '529982247250',
      '../x',
    ]) {
      const { response, body } = await call(cpf)
      assert.equal(response.status, 400, cpf)
      assert.deepEqual(body, { error: 'CPF inválido.' })
    }
    assert.equal(harness.calls.length, 0)
  })

  test('toda resposta sai com Cache-Control: no-store', async () => {
    respondWith([ownerVehicle()])
    const ok = await call()
    assert.equal(ok.response.headers.get('cache-control'), 'no-store')

    setFlag('false')
    assert.equal(
      (await call()).response.headers.get('cache-control'),
      'no-store'
    )

    setFlag('true')
    assert.equal(
      (await call('123')).response.headers.get('cache-control'),
      'no-store'
    )

    harness.people = () => rmi(403, { error: 'x' })
    assert.equal(
      (await call()).response.headers.get('cache-control'),
      'no-store'
    )
  })

  test('CPF com máscara é aceito e vai ao RMI só com os dígitos, com timeout', async () => {
    respondWith([])
    const { response } = await call(CPF_MASKED)
    assert.equal(response.status, 200)
    const [rmiCall] = harness.calls
    assert.equal(rmiCall.fn, 'people')
    assert.equal(rmiCall.arg, CPF)
    assert.ok(rmiCall.options?.signal instanceof AbortSignal)
  })
})

describe('GET /api/cadmicro/pessoas/[cpf]: arquivos assinados', () => {
  test('dono: os três arquivos saem assinados, com nome e tipo', async () => {
    respondWith([ownerVehicle()])
    const { response, body } = await call()
    assert.equal(response.status, 200)
    assert.equal(body.person.name, 'Ana Paula')
    const [vehicle] = body.vehicles
    assert.equal(vehicle.id, 'veiculo-1')
    assert.deepEqual(vehicle.files.serial, {
      status: 'disponivel',
      signedUrl: `https://assinada.test/${BUCKET}/mobilidade/${CPF}/serial/${UUID_A}.png?X-Goog-Signature=assinatura`,
      fileName: 'numero-serie.png',
      isPdf: false,
    })
    assert.equal(vehicle.files.vehicle.status, 'disponivel')
    assert.equal(vehicle.files.vehicle.isPdf, false)
    assert.equal(vehicle.files.invoice.status, 'disponivel')
    assert.equal(vehicle.files.invoice.isPdf, true)
    assert.equal(vehicle.files.invoice.fileName, 'nota.pdf')
  })

  test('a assinatura é V4, de leitura e vale 15 minutos', async () => {
    respondWith([ownerVehicle()])
    const before = Date.now()
    await call()
    const { signed } = globalThis.__cadmicro
    assert.equal(signed.length, 3)
    for (const entry of signed) {
      assert.equal(entry.bucket, BUCKET)
      assert.equal(entry.options.version, 'v4')
      assert.equal(entry.options.action, 'read')
      const ttl = (entry.options.expires as number) - before
      assert.ok(
        ttl >= 15 * 60 * 1000 && ttl < 15 * 60 * 1000 + 5000,
        String(ttl)
      )
    }
    assert.deepEqual(
      signed.map(entry => entry.path).sort(),
      [
        `mobilidade/${CPF}/invoice/${UUID_C}.pdf`,
        `mobilidade/${CPF}/serial/${UUID_A}.png`,
        `mobilidade/${CPF}/vehicle/${UUID_B}.jpg`,
      ].sort()
    )
  })

  test('as credenciais do GCS vêm do ambiente, com \\n da chave convertido', async () => {
    respondWith([ownerVehicle()])
    await call()
    const [options] = harness.storageOptions as {
      credentials: { client_email: string; private_key: string }
    }[]
    assert.equal(
      options.credentials.client_email,
      'portal@projeto-sintetico.iam.gserviceaccount.com'
    )
    assert.match(
      options.credentials.private_key,
      /BEGIN KEY-----\nsintetica\n-----END/
    )
  })

  test('a URL crua do GCS nunca vai ao navegador', async () => {
    respondWith([ownerVehicle()])
    const { text, body } = await call()
    assert.doesNotMatch(text, /storage\.googleapis\.com/)
    assert.doesNotMatch(text, /_photo_url|photo_file_name/)
    for (const vehicle of body.vehicles) {
      for (const file of Object.values(vehicle.files) as {
        signedUrl?: string
      }[]) {
        assert.doesNotMatch(
          file.signedUrl ?? '',
          /^https:\/\/storage\.googleapis\.com/
        )
      }
    }
  })

  test('URL de outro bucket, outro host ou fora de mobilidade/ nunca é assinada', async () => {
    respondWith([
      ownerVehicle({
        serial_number_photo_url: objectUrl(
          CPF,
          'serial',
          `${UUID_A}.png`,
          'bucket-de-outro-projeto'
        ),
        vehicle_photo_url: `https://evil.example.com/${BUCKET}/mobilidade/${CPF}/vehicle/${UUID_B}.jpg`,
        invoice_photo_url: `https://storage.googleapis.com/${BUCKET}/cursos/capa.png`,
      }),
    ])
    const { body } = await call()
    assert.equal(harness.signed.length, 0)
    const [vehicle] = body.vehicles
    for (const kind of ['serial', 'vehicle', 'invoice']) {
      assert.deepEqual(vehicle.files[kind], { status: 'indisponivel' }, kind)
    }
  })

  test('URL na pasta de outro CPF nunca é assinada, nem com travessia de caminho', async () => {
    respondWith([
      ownerVehicle({
        serial_number_photo_url: objectUrl(
          OWNER_CPF,
          'serial',
          `${UUID_A}.png`
        ),
        vehicle_photo_url: `https://storage.googleapis.com/${BUCKET}/mobilidade/${OWNER_CPF}/../${CPF}/vehicle/${UUID_B}.jpg`,
        invoice_photo_url: objectUrl(CPF, 'serial', `${UUID_C}.pdf`),
      }),
    ])
    const { body } = await call()
    assert.equal(harness.signed.length, 0)
    for (const file of Object.values(body.vehicles[0].files)) {
      assert.deepEqual(file, { status: 'indisponivel' })
    }
  })

  test('um arquivo inválido não derruba os outros do equipamento', async () => {
    respondWith([
      ownerVehicle({
        serial_number_photo_url: 'https://evil.example.com/x.png',
      }),
    ])
    const { body } = await call()
    const { files } = body.vehicles[0]
    assert.equal(files.serial.status, 'indisponivel')
    assert.equal(files.vehicle.status, 'disponivel')
    assert.equal(files.invoice.status, 'disponivel')
  })

  test('condutor: a pasta esperada é a do proprietário, não a da pessoa consultada', async () => {
    respondWith([
      {
        id: 'veiculo-2',
        role: 'conductor',
        has_invoice: false,
        owner: { cpf: OWNER_CPF, name: 'Beto', phone: '(21) 99999-0000' },
        serial_number_photo_url: objectUrl(
          OWNER_CPF,
          'serial',
          `${UUID_A}.png`
        ),
        vehicle_photo_url: objectUrl(CPF, 'vehicle', `${UUID_B}.jpg`),
      },
    ])
    const { body } = await call()
    const [vehicle] = body.vehicles
    assert.equal(vehicle.role, 'conductor')
    assert.equal(vehicle.owner.name, 'Beto')
    assert.equal(vehicle.files.serial.status, 'disponivel')
    assert.equal(vehicle.files.vehicle.status, 'indisponivel')
    assert.deepEqual(
      harness.signed.map(entry => entry.path),
      [`mobilidade/${OWNER_CPF}/serial/${UUID_A}.png`]
    )
  })

  test('condutor sem CPF do proprietário: nenhum arquivo é assinado', async () => {
    respondWith([
      {
        id: 'veiculo-2',
        role: 'conductor',
        owner: { name: 'Beto' },
        serial_number_photo_url: objectUrl(
          OWNER_CPF,
          'serial',
          `${UUID_A}.png`
        ),
        vehicle_photo_url: objectUrl(CPF, 'vehicle', `${UUID_B}.jpg`),
      },
    ])
    const { body } = await call()
    assert.equal(harness.signed.length, 0)
    assert.equal(body.vehicles[0].files.serial.status, 'indisponivel')
    assert.equal(body.vehicles[0].files.vehicle.status, 'indisponivel')
  })

  test('proprietário com CPF mascarado: o CPF do caminho continua sendo o do RMI validado', async () => {
    respondWith([
      {
        id: 'veiculo-2',
        role: 'conductor',
        owner: { cpf: '111.444.777-35', name: 'Beto' },
        serial_number_photo_url: objectUrl(
          OWNER_CPF,
          'serial',
          `${UUID_A}.png`
        ),
      },
    ])
    const { body } = await call()
    assert.equal(body.vehicles[0].files.serial.status, 'disponivel')
  })

  test('sem credenciais do GCS: a página carrega e os arquivos ficam indisponíveis', async () => {
    clearGcsEnv()
    respondWith([ownerVehicle()])
    const { response, body } = await call()
    assert.equal(response.status, 200)
    assert.equal(harness.signed.length, 0)
    for (const file of Object.values(body.vehicles[0].files)) {
      assert.deepEqual(file, { status: 'indisponivel' })
    }
  })

  test('chave privada rejeitada pelo cliente do GCS: mesmo efeito de não ter credenciais', async () => {
    harness.storageConstructorFails = true
    respondWith([ownerVehicle()])
    const { response, body } = await call()
    assert.equal(response.status, 200)
    assert.equal(body.vehicles[0].files.serial.status, 'indisponivel')
  })

  test('falha ao assinar: o arquivo fica indisponível e a consulta segue', async () => {
    harness.signFails = true
    respondWith([ownerVehicle()])
    const { response, body, text } = await call()
    assert.equal(response.status, 200)
    for (const file of Object.values(body.vehicles[0].files)) {
      assert.deepEqual(file, { status: 'indisponivel' })
    }
    assert.doesNotMatch(text, /falha ao assinar/)
  })

  test('sem nota fiscal: "ausente"; com nota declarada mas sem arquivo: "indisponivel"', async () => {
    respondWith([
      ownerVehicle({ id: 'a', has_invoice: false, invoice_photo_url: null }),
      ownerVehicle({ id: 'b', has_invoice: true, invoice_photo_url: null }),
      ownerVehicle({ id: 'c', has_invoice: false, invoice_photo_url: '' }),
    ])
    const { body } = await call()
    const byId = Object.fromEntries(
      body.vehicles.map(
        (vehicle: { id: string; files: Record<string, unknown> }) => [
          vehicle.id,
          vehicle.files.invoice,
        ]
      )
    )
    assert.deepEqual(byId.a, { status: 'ausente' })
    assert.deepEqual(byId.b, { status: 'indisponivel' })
    assert.deepEqual(byId.c, { status: 'ausente' })
  })

  test('arquivo sem nome informado usa o nome do objeto', async () => {
    respondWith([ownerVehicle({ vehicle_photo_file_name: undefined })])
    const { body } = await call()
    assert.equal(body.vehicles[0].files.vehicle.fileName, `${UUID_B}.jpg`)
  })

  test('mantém alerta, condutores e dados do equipamento', async () => {
    respondWith([ownerVehicle()])
    const { body } = await call()
    const [vehicle] = body.vehicles
    assert.deepEqual(vehicle.serialAlert, { level: 'high', activeRecords: 2 })
    assert.equal(vehicle.conductors[0].name, 'Beto')
    assert.equal(vehicle.brandName, 'Honda')
    assert.equal(vehicle.registrationNumber, 'RJ-E-000001')
  })
})

describe('GET /api/cadmicro/pessoas/[cpf]: erros do RMI', () => {
  const cases: [number, number, string][] = [
    [400, 400, 'CPF inválido.'],
    [401, 401, 'Sessão expirada. Entre novamente.'],
    [403, 403, 'Você não tem permissão para consultar o CadMicro.'],
    [404, 404, 'Pessoa não encontrada ou sem equipamento.'],
    [
      503,
      503,
      'Serviço de autorização indisponível. Tente de novo em instantes.',
    ],
    [504, 504, 'A consulta demorou demais. Tente de novo.'],
    [
      500,
      502,
      'Não foi possível consultar o cadastro. Tente de novo em instantes.',
    ],
    [
      429,
      502,
      'Não foi possível consultar o cadastro. Tente de novo em instantes.',
    ],
    [
      302,
      502,
      'Não foi possível consultar o cadastro. Tente de novo em instantes.',
    ],
  ]

  for (const [upstream, expectedStatus, message] of cases) {
    test(`RMI ${upstream} vira ${expectedStatus} em português, sem repassar o texto do RMI`, async () => {
      harness.people = () =>
        rmi(upstream, { error: `erro interno do rmi para ${CPF}` })
      const { response, body, text } = await call()
      assert.equal(response.status, expectedStatus)
      assert.deepEqual(body, { error: message })
      assert.doesNotMatch(text, new RegExp(CPF))
    })
  }

  test('corpo 200 sem pessoa ou que não é JSON: 502', async () => {
    for (const data of [{}, { vehicles: [] }, 'Bad Gateway', null]) {
      harness.people = () => rmi(200, data)
      const { response, body } = await call()
      assert.equal(response.status, 502, JSON.stringify(data))
      assert.equal(
        body.error,
        'Não foi possível consultar o cadastro. Tente de novo em instantes.'
      )
    }
  })

  test('timeout na chamada ao RMI: 504', async () => {
    harness.people = () => {
      throw new DOMException(
        'The operation was aborted due to timeout',
        'TimeoutError'
      )
    }
    const { response, body } = await call()
    assert.equal(response.status, 504)
    assert.equal(body.error, 'A consulta demorou demais. Tente de novo.')
  })

  test('erro de rede ou de configuração: 502, sem a mensagem original', async () => {
    harness.people = () => {
      throw new TypeError(`fetch failed: /mobilidade/inspection/people/${CPF}`)
    }
    const { response, text } = await call()
    assert.equal(response.status, 502)
    assert.doesNotMatch(text, new RegExp(CPF))
    assert.doesNotMatch(text, /fetch failed/)
  })
})

describe('GET /api/cadmicro/pessoas/[cpf]: CADMICRO_MOCK_DATA', () => {
  test('mock ligado: devolve fixture sem chamar o RMI', async () => {
    setMock('true')
    const { response, body } = await call('10000000019')
    assert.equal(response.status, 200)
    assert.equal(body.person.cpf, '10000000019')
    assert.equal(body.person.name, 'Ana Paula Silva')
    assert.equal(body.vehicles.length, 1)
    assert.equal(body.vehicles[0].serialAlert.level, 'none')
    assert.equal(body.vehicles[0].files.serial.status, 'ausente')
    assert.equal(harness.calls.length, 0)
  })

  test('mock ligado: CPF fora do catálogo → 404, sem RMI', async () => {
    setMock('true')
    const { response, body } = await call('39053344705')
    assert.equal(response.status, 404)
    assert.deepEqual(body, {
      error: 'Pessoa não encontrada ou sem equipamento.',
    })
    assert.equal(harness.calls.length, 0)
  })

  test('mock desligado: segue para o RMI', async () => {
    setMock('false')
    respondWith([ownerVehicle()])
    const { response } = await call()
    assert.equal(response.status, 200)
    assert.equal(harness.calls.length, 1)
    assert.equal(harness.calls[0].fn, 'people')
  })
})
