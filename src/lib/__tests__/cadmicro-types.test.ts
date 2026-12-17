import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// CadMicro: os models do Orval têm todos os campos opcionais. Os conversores
// entregam tipos estritos (sem undefined) e descartam o que a tela não consegue
// usar. Aqui só entram dados sintéticos.

const { toCadmicroPessoaOrigem, toCadmicroSerie, toContato, toAlertLevel } =
  await import('../../types/cadmicro.ts')

const CPF = '52998224725'
const OWNER_CPF = '11144477735'

describe('toAlertLevel', () => {
  test('os quatro níveis passam; qualquer outra coisa vira "none"', () => {
    for (const level of ['high', 'medium', 'info', 'none']) {
      assert.equal(toAlertLevel(level), level)
    }
    for (const level of [undefined, null, '', 'HIGH', 'critical', 3, {}]) {
      assert.equal(toAlertLevel(level), 'none', JSON.stringify(level))
    }
  })
})

describe('toContato', () => {
  test('campos ausentes viram texto vazio', () => {
    assert.deepEqual(toContato(undefined), {
      cpf: '',
      name: '',
      phone: '',
      email: '',
    })
    assert.deepEqual(toContato(null), {
      cpf: '',
      name: '',
      phone: '',
      email: '',
    })
    assert.deepEqual(toContato({ name: 'Ana' }), {
      cpf: '',
      name: 'Ana',
      phone: '',
      email: '',
    })
  })

  test('valores que não são texto viram texto vazio', () => {
    const contact = toContato({
      cpf: 1,
      name: null,
      phone: {},
      email: [],
    } as never)
    assert.deepEqual(contact, { cpf: '', name: '', phone: '', email: '' })
  })
})

describe('toCadmicroPessoaOrigem', () => {
  test('corpo sem pessoa ou que não é objeto vira null', () => {
    for (const data of [
      undefined,
      null,
      {},
      { vehicles: [] },
      'texto',
      42,
      [],
    ]) {
      assert.equal(
        toCadmicroPessoaOrigem(data as never, CPF),
        null,
        JSON.stringify(data)
      )
    }
  })

  test('pessoa sem equipamentos: lista vazia, CPF consultado como reserva', () => {
    const result = toCadmicroPessoaOrigem({ person: { name: 'Ana' } }, CPF)
    assert.ok(result)
    assert.equal(result.person.cpf, CPF)
    assert.equal(result.person.name, 'Ana')
    assert.deepEqual(result.vehicles, [])
  })

  test('o CPF devolvido pelo RMI tem precedência sobre o consultado', () => {
    const result = toCadmicroPessoaOrigem(
      { person: { cpf: OWNER_CPF, name: 'Ana' } },
      CPF
    )
    assert.equal(result?.person.cpf, OWNER_CPF)
  })

  test('equipamento só com id e vínculo: o resto vira vazio, sem undefined', () => {
    const result = toCadmicroPessoaOrigem(
      { person: {}, vehicles: [{ id: 'v1', role: 'owner' }] },
      CPF
    )
    assert.ok(result)
    assert.deepEqual(result.vehicles, [
      {
        id: 'v1',
        role: 'owner',
        displayName: '',
        vehicleType: null,
        brandName: '',
        modelName: '',
        color: '',
        serialNumber: '',
        registrationNumber: '',
        hasInvoice: false,
        createdAt: '',
        owner: null,
        conductors: [],
        serialAlert: { level: 'none', activeRecords: 0 },
        files: { serial: null, vehicle: null, invoice: null },
      },
    ])
  })

  test('descarta equipamento sem id ou com vínculo desconhecido', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: {},
        vehicles: [
          { role: 'owner' },
          { id: '', role: 'owner' },
          { id: 'v2' },
          { id: 'v3', role: 'admin' as never },
          null as never,
          { id: 'v4', role: 'conductor' },
        ],
      },
      CPF
    )
    assert.deepEqual(
      result?.vehicles.map(vehicle => vehicle.id),
      ['v4']
    )
  })

  test('dono: condutores e arquivos; a URL crua fica só na origem', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: { cpf: CPF, name: 'Ana Paula', phone: '(21) 98111-0001' },
        vehicles: [
          {
            id: 'v1',
            role: 'owner',
            display_name: 'Minha moto',
            vehicle_type: 'ciclomotor',
            brand_name: 'Honda',
            model_name: 'Biz 125',
            color: 'Vermelho',
            serial_number: '9C2JC30',
            registration_number: 'RJ-E-000001',
            has_invoice: true,
            created_at: '2026-03-01T12:00:00Z',
            serial_number_photo_url: 'https://exemplo.test/serie.png',
            serial_number_photo_file_name: 'numero-serie.png',
            vehicle_photo_url: 'https://exemplo.test/moto.jpg',
            invoice_photo_url: 'https://exemplo.test/nota.pdf',
            invoice_photo_file_name: 'nota.pdf',
            owner: null,
            conductors: [{ cpf: OWNER_CPF, name: 'Beto' }],
            serial_alert: { level: 'high', active_records: 2 },
          },
        ],
      },
      CPF
    )
    assert.ok(result)
    const [vehicle] = result.vehicles
    assert.equal(vehicle.owner, null)
    assert.equal(vehicle.vehicleType, 'ciclomotor')
    assert.equal(vehicle.hasInvoice, true)
    assert.deepEqual(vehicle.conductors, [
      { cpf: OWNER_CPF, name: 'Beto', phone: '', email: '' },
    ])
    assert.deepEqual(vehicle.serialAlert, { level: 'high', activeRecords: 2 })
    assert.deepEqual(vehicle.files.serial, {
      url: 'https://exemplo.test/serie.png',
      fileName: 'numero-serie.png',
    })
    assert.deepEqual(vehicle.files.vehicle, {
      url: 'https://exemplo.test/moto.jpg',
      fileName: '',
    })
    assert.equal(vehicle.files.invoice?.fileName, 'nota.pdf')
  })

  test('condutor: proprietário preenchido e lista de condutores vazia', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: { cpf: CPF },
        vehicles: [
          {
            id: 'v1',
            role: 'conductor',
            owner: { cpf: OWNER_CPF, name: 'Beto', phone: '(21) 99999-0000' },
            conductors: [],
          },
        ],
      },
      CPF
    )
    const [vehicle] = result?.vehicles ?? []
    assert.equal(vehicle.role, 'conductor')
    assert.equal(vehicle.owner?.cpf, OWNER_CPF)
    assert.equal(vehicle.owner?.name, 'Beto')
    assert.deepEqual(vehicle.conductors, [])
  })

  test('proprietário vazio vira null (a tela mostra "Não informado")', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: {},
        vehicles: [{ id: 'v1', role: 'conductor', owner: {} }],
      },
      CPF
    )
    assert.equal(result?.vehicles[0].owner, null)
  })

  test('URL de arquivo vazia, em branco ou null: sem arquivo', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: {},
        vehicles: [
          {
            id: 'v1',
            role: 'owner',
            serial_number_photo_url: '',
            vehicle_photo_url: '   ',
            invoice_photo_url: null,
          },
        ],
      },
      CPF
    )
    assert.deepEqual(result?.vehicles[0].files, {
      serial: null,
      vehicle: null,
      invoice: null,
    })
  })

  test('tipo de equipamento e nível desconhecidos viram null e "none"', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: {},
        vehicles: [
          {
            id: 'v1',
            role: 'owner',
            vehicle_type: 'patinete' as never,
            serial_alert: { level: 'critical' as never, active_records: -3 },
          },
        ],
      },
      CPF
    )
    assert.equal(result?.vehicles[0].vehicleType, null)
    assert.deepEqual(result?.vehicles[0].serialAlert, {
      level: 'none',
      activeRecords: 0,
    })
  })

  test('listas que não são listas viram vazias', () => {
    const result = toCadmicroPessoaOrigem(
      {
        person: {},
        vehicles: [{ id: 'v1', role: 'owner', conductors: 'x' as never }],
      },
      CPF
    )
    assert.deepEqual(result?.vehicles[0].conductors, [])
    const noList = toCadmicroPessoaOrigem(
      { person: {}, vehicles: 'x' as never },
      CPF
    )
    assert.deepEqual(noList?.vehicles, [])
  })
})

describe('toCadmicroSerie', () => {
  test('corpo que não é objeto vira null', () => {
    for (const data of [undefined, null, 'texto', 42, []]) {
      assert.equal(toCadmicroSerie(data as never), null, JSON.stringify(data))
    }
  })

  test('série sem cadastro: listas vazias e nível "none"', () => {
    assert.deepEqual(toCadmicroSerie({}), {
      serialNormalized: '',
      alert: {
        level: 'none',
        activeRecords: 0,
        distinctOwners: 0,
        lowConfidence: false,
      },
      records: [],
      previousRecords: [],
      truncated: false,
    })
  })

  test('alerta, registros ativos e histórico', () => {
    const result = toCadmicroSerie({
      serial_number_normalized: 'AB123XYZ',
      alert: {
        level: 'high',
        active_records: 2,
        distinct_owners: 2,
        low_confidence: true,
      },
      truncated: true,
      records: [
        {
          vehicle_id: 'v1',
          display_name: 'Bike',
          vehicle_type: 'bicicleta_eletrica',
          brand_name: 'Caloi',
          model_name: 'E-Vibe',
          color: 'Preto',
          serial_number: 'AB-123-XYZ',
          registration_number: 'RJ-E-000001',
          created_at: '2026-01-01T00:00:00Z',
          first_registered: true,
          owner: { cpf: OWNER_CPF, name: 'Beto', phone: '(21) 99999-0000' },
          conductors_count: 1,
        },
        { display_name: 'sem id' },
      ],
      previous_records: [
        {
          brand_name: 'Caloi',
          model_name: 'E-Vibe',
          owner: { cpf: CPF, name: 'Ana' },
          created_at: '2025-01-01T00:00:00Z',
          deleted_at: '2025-06-01T00:00:00Z',
        },
        null as never,
      ],
    })
    assert.ok(result)
    assert.equal(result.serialNormalized, 'AB123XYZ')
    assert.deepEqual(result.alert, {
      level: 'high',
      activeRecords: 2,
      distinctOwners: 2,
      lowConfidence: true,
    })
    assert.equal(result.truncated, true)
    assert.equal(result.records.length, 1)
    assert.equal(result.records[0].vehicleId, 'v1')
    assert.equal(result.records[0].firstRegistered, true)
    assert.equal(result.records[0].conductorsCount, 1)
    assert.equal(result.records[0].owner.name, 'Beto')
    assert.equal(result.previousRecords.length, 1)
    assert.equal(result.previousRecords[0].owner.cpf, CPF)
    assert.equal(result.previousRecords[0].deletedAt, '2025-06-01T00:00:00Z')
  })

  test('histórico não carrega telefone nem e-mail que o RMI não mandou', () => {
    const result = toCadmicroSerie({
      previous_records: [{ owner: { cpf: CPF, name: 'Ana' } }],
    })
    assert.equal(result?.previousRecords[0].owner.phone, '')
    assert.equal(result?.previousRecords[0].owner.email, '')
  })
})
