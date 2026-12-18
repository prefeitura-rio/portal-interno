import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { registerSrcLoader } from './support/register-src-loader.ts'

registerSrcLoader()

const {
  DEMO_CASES,
  MOCK_CONTATOS,
  MOCK_SERIAIS,
  getMockPessoa,
  getMockSerie,
  shouldServeCadmicroMock,
} = await import('../cadmicro-mock.ts')
const { isCadmicroMockEnabled } = await import('../feature-flags.ts')
const { parseCpf, parseSerialNumber } = await import('../cadmicro-params.ts')

const ORIGINAL_MOCK = process.env.CADMICRO_MOCK_DATA

function setMock(value: string | undefined): void {
  if (value === undefined)
    Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  else process.env.CADMICRO_MOCK_DATA = value
}

beforeEach(() => setMock(undefined))
afterEach(() => setMock(ORIGINAL_MOCK))

describe('cadmicro-mock: catálogo da demo SEOP', () => {
  test('DEMO_CASES cobre os níveis de alerta e estados vazios', () => {
    const labels = DEMO_CASES.map(c => c.label)
    assert.ok(labels.includes('Cadastro limpo'))
    assert.ok(labels.includes('Alerta alto (duplicado)'))
    assert.ok(labels.includes('Alerta médio (marcas)'))
    assert.ok(labels.includes('Duplicidade do próprio dono'))
    assert.ok(labels.includes('Histórico com outro proprietário'))
    assert.ok(labels.includes('Condutor'))
    assert.ok(labels.includes('Série pouco confiável'))
    assert.ok(labels.includes('Série sem cadastro'))
    assert.ok(labels.includes('CPF sem equipamento'))
  })

  test('CPFs do catálogo passam em parseCpf', () => {
    for (const contact of Object.values(MOCK_CONTATOS)) {
      assert.equal(parseCpf(contact.cpf), contact.cpf, contact.name)
    }
    assert.equal(parseCpf('390.533.447-05'), '39053344705')
  })

  test('séries do catálogo passam em parseSerialNumber', () => {
    for (const serial of Object.values(MOCK_SERIAIS)) {
      assert.equal(parseSerialNumber(serial), serial, serial)
    }
  })

  test('getMockPessoa: limpo, high, medium, info, conductor, mixed', () => {
    const limpo = getMockPessoa(MOCK_CONTATOS.limpo.cpf)
    assert.ok(limpo)
    assert.equal(limpo.vehicles[0].serialAlert.level, 'none')

    const high = getMockPessoa(MOCK_CONTATOS.highA.cpf)
    assert.ok(high)
    assert.equal(high.vehicles[0].serialAlert.level, 'high')

    const medium = getMockPessoa(MOCK_CONTATOS.mediumA.cpf)
    assert.ok(medium)
    assert.equal(medium.vehicles[0].serialAlert.level, 'medium')

    const infoOwn = getMockPessoa(MOCK_CONTATOS.infoOwn.cpf)
    assert.ok(infoOwn)
    assert.equal(infoOwn.vehicles.length, 2)
    assert.equal(infoOwn.vehicles[0].serialAlert.level, 'info')

    const conductor = getMockPessoa(MOCK_CONTATOS.conductor.cpf)
    assert.ok(conductor)
    assert.equal(conductor.vehicles[0].role, 'conductor')
    assert.equal(conductor.vehicles[0].owner?.cpf, MOCK_CONTATOS.limpo.cpf)

    const mixed = getMockPessoa(MOCK_CONTATOS.mixed.cpf)
    assert.ok(mixed)
    assert.equal(mixed.vehicles.length, 2)
    assert.equal(mixed.vehicles[0].serialAlert.level, 'none')
    assert.equal(mixed.vehicles[1].serialAlert.level, 'high')
  })

  test('getMockPessoa: CPF fora do catálogo → null', () => {
    assert.equal(getMockPessoa('39053344705'), null)
  })

  test('getMockSerie: high / medium / info / lowConfidence / vazio', () => {
    const high = getMockSerie(MOCK_SERIAIS.high)
    assert.equal(high.alert.level, 'high')
    assert.equal(high.records.length, 2)

    const medium = getMockSerie(MOCK_SERIAIS.medium)
    assert.equal(medium.alert.level, 'medium')
    assert.equal(medium.records[0].brandName, 'Caloi')
    assert.equal(medium.records[1].brandName, 'Oggi')

    const infoHist = getMockSerie(MOCK_SERIAIS.infoHist)
    assert.equal(infoHist.alert.level, 'info')
    assert.equal(infoHist.previousRecords.length, 1)

    const low = getMockSerie(MOCK_SERIAIS.lowConf)
    assert.equal(low.alert.lowConfidence, true)

    const empty = getMockSerie(MOCK_SERIAIS.vazio)
    assert.equal(empty.alert.level, 'none')
    assert.deepEqual(empty.records, [])
  })

  test('getMockSerie: normaliza hífen (dup-high-01 = DUPHIGH01)', () => {
    const a = getMockSerie('dup-high-01')
    const b = getMockSerie('DUPHIGH01')
    assert.equal(a.serialNormalized, b.serialNormalized)
    assert.equal(a.alert.level, 'high')
  })

  test('grafo CPF ↔ série: donos do high batem com a busca por série', () => {
    const serie = getMockSerie(MOCK_SERIAIS.high)
    const ownerCpfs = serie.records.map(r => r.owner.cpf).sort()
    assert.deepEqual(ownerCpfs, [
      MOCK_CONTATOS.highA.cpf,
      MOCK_CONTATOS.highB.cpf,
    ])
    for (const cpf of ownerCpfs) {
      const pessoa = getMockPessoa(cpf)
      assert.ok(pessoa)
      assert.ok(pessoa.vehicles.some(v => v.serialNumber === MOCK_SERIAIS.high))
    }
  })

  test('CADMICRO_MOCK_DATA: só "true" liga isCadmicroMockEnabled / shouldServe', () => {
    setMock('true')
    assert.equal(isCadmicroMockEnabled(), true)
    assert.equal(shouldServeCadmicroMock(), true)
    setMock('false')
    assert.equal(isCadmicroMockEnabled(), false)
    assert.equal(shouldServeCadmicroMock(), false)
    setMock(undefined)
    assert.equal(isCadmicroMockEnabled(), false)
  })
})
