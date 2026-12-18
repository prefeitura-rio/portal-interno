/**
 * Fixtures fictícios do CadMicro para demonstração com a SEOP.
 *
 * CPFs com dígitos verificadores válidos e nomes inventados — não são titulares
 * reais. O grafo CPF ↔ nº de série é cruzado: pesquisar o CPF de um dono e o
 * número do equipamento conta a mesma história (alerta, vínculos, histórico).
 *
 * Ativado só com `CADMICRO_MOCK_DATA=true` (ver `isCadmicroMockEnabled`).
 */
import { normalizeSerialNumber } from '@/lib/cadmicro-params'
import type {
  CadmicroArquivo,
  CadmicroContato,
  CadmicroPessoa,
  CadmicroRegistroAnterior,
  CadmicroRegistroSerie,
  CadmicroSerie,
  CadmicroVeiculo,
} from '@/types/cadmicro'

const AUSENTE: CadmicroArquivo = { status: 'ausente' }
const FILES_AUSENTES: CadmicroVeiculo['files'] = {
  serial: AUSENTE,
  vehicle: AUSENTE,
  invoice: AUSENTE,
}

/** Contatos reutilizados no grafo. */
export const MOCK_CONTATOS = {
  limpo: {
    cpf: '10000000019',
    name: 'Ana Paula Silva',
    phone: '(21) 98000-0001',
    email: 'ana.demo@example.com',
  },
  highA: {
    cpf: '10111111102',
    name: 'Bruno Costa Oliveira',
    phone: '(21) 98000-0002',
    email: 'bruno.demo@example.com',
  },
  highB: {
    cpf: '10222222280',
    name: 'Carla Mendes Souza',
    phone: '(21) 98000-0003',
    email: 'carla.demo@example.com',
  },
  mediumA: {
    cpf: '10333333365',
    name: 'Diego Ferreira Lima',
    phone: '(21) 98000-0004',
    email: 'diego.demo@example.com',
  },
  mediumB: {
    cpf: '10444444440',
    name: 'Elena Rocha Santos',
    phone: '(21) 98000-0005',
    email: 'elena.demo@example.com',
  },
  infoOwn: {
    cpf: '10555555526',
    name: 'Fábio Nunes Alves',
    phone: '(21) 98000-0006',
    email: 'fabio.demo@example.com',
  },
  infoHist: {
    cpf: '10666666601',
    name: 'Gabriela Pinto Reis',
    phone: '(21) 98000-0007',
    email: 'gabriela.demo@example.com',
  },
  histAnterior: {
    cpf: '10999999958',
    name: 'Helena Dias Moreira',
    phone: '',
    email: '',
  },
  conductor: {
    cpf: '10777777797',
    name: 'Igor Barbosa Cruz',
    phone: '(21) 98000-0008',
    email: 'igor.demo@example.com',
  },
  mixed: {
    cpf: '10888888872',
    name: 'Juliana Teixeira Ramos',
    phone: '(21) 98000-0009',
    email: 'juliana.demo@example.com',
  },
} as const satisfies Record<string, CadmicroContato>

/** Números de série da demo (aceitos por `parseSerialNumber`). */
export const MOCK_SERIAIS = {
  limpo: 'CLEAN-BIKE-01',
  high: 'DUP-HIGH-01',
  medium: 'DUP-MED-01',
  infoOwn: 'DUP-INFO-OWN',
  infoHist: 'DUP-INFO-HIST',
  lowConf: '0000',
  vazio: 'EMPTY-999',
  mixedLimpo: 'MIX-CLEAN-02',
} as const

export interface CadmicroDemoCase {
  /** Rótulo curto para o apresentador. */
  label: string
  /** CPF a digitar (com máscara amigável) ou null se o caso é só por série. */
  cpf: string | null
  /** Nº de série a digitar, ou null se o caso é só por CPF. */
  serie: string | null
  /** O que a tela deve mostrar. */
  expectativa: string
}

/**
 * Roteiro da demo: CPF/série → caso de uso. O banner da UI lista estes itens.
 */
export const DEMO_CASES: readonly CadmicroDemoCase[] = [
  {
    label: 'Cadastro limpo',
    cpf: '100.000.000-19',
    serie: MOCK_SERIAIS.limpo,
    expectativa: 'Sem alerta; um equipamento; condutor vinculado.',
  },
  {
    label: 'Alerta alto (duplicado)',
    cpf: '101.111.111-02',
    serie: MOCK_SERIAIS.high,
    expectativa:
      'Selo “Nº de série duplicado”; banner high (dois proprietários).',
  },
  {
    label: 'Outro dono do duplicado',
    cpf: '102.222.222-80',
    serie: MOCK_SERIAIS.high,
    expectativa: 'Mesma série DUP-HIGH-01; segundo proprietário ativo.',
  },
  {
    label: 'Alerta médio (marcas)',
    cpf: '103.333.333-65',
    serie: MOCK_SERIAIS.medium,
    expectativa: 'Selo “Nº de série em marcas diferentes”; banner medium.',
  },
  {
    label: 'Duplicidade do próprio dono',
    cpf: '105.555.555-26',
    serie: MOCK_SERIAIS.infoOwn,
    expectativa: 'Selo com histórico; banner info (mesmo dono 2×).',
  },
  {
    label: 'Histórico com outro proprietário',
    cpf: '106.666.666-01',
    serie: MOCK_SERIAIS.infoHist,
    expectativa: 'Banner info + lista de cadastros excluídos.',
  },
  {
    label: 'Condutor',
    cpf: '107.777.777-97',
    serie: null,
    expectativa: 'Vínculo condutor; mostra dados do proprietário.',
  },
  {
    label: 'Vários alertas no mesmo CPF',
    cpf: '108.888.888-72',
    serie: null,
    expectativa: 'Equipamento limpo + vínculo condutor com série duplicada.',
  },
  {
    label: 'Série pouco confiável',
    cpf: null,
    serie: MOCK_SERIAIS.lowConf,
    expectativa: 'Banner lowConfidence (“Nº de série pouco confiável”).',
  },
  {
    label: 'Série sem cadastro',
    cpf: null,
    serie: MOCK_SERIAIS.vazio,
    expectativa: '“Nenhum cadastro com este número de série.”',
  },
  {
    label: 'CPF sem equipamento',
    cpf: '390.533.447-05',
    serie: null,
    expectativa: '404 — pessoa não encontrada ou sem equipamento.',
  },
]

function veiculo(partial: Omit<CadmicroVeiculo, 'files'>): CadmicroVeiculo {
  return { ...partial, files: FILES_AUSENTES }
}

function registro(partial: CadmicroRegistroSerie): CadmicroRegistroSerie {
  return partial
}

const VEICULO_LIMPO = veiculo({
  id: 'mock-veiculo-limpo',
  role: 'owner',
  displayName: 'Bike da Ana',
  vehicleType: 'bicicleta_eletrica',
  brandName: 'Caloi',
  modelName: 'E-Vibe',
  color: 'Preto',
  serialNumber: MOCK_SERIAIS.limpo,
  registrationNumber: 'RJ-E-900001',
  hasInvoice: true,
  createdAt: '2026-01-10T14:00:00Z',
  owner: null,
  conductors: [MOCK_CONTATOS.conductor],
  serialAlert: { level: 'none', activeRecords: 1 },
})

const VEICULO_HIGH_A = veiculo({
  id: 'mock-veiculo-high-a',
  role: 'owner',
  displayName: 'Patinete do Bruno',
  vehicleType: 'autopropelido',
  brandName: 'Xiaomi',
  modelName: 'Pro 2',
  color: 'Cinza',
  serialNumber: MOCK_SERIAIS.high,
  registrationNumber: 'RJ-E-900002',
  hasInvoice: true,
  createdAt: '2025-11-01T10:00:00Z',
  owner: null,
  conductors: [MOCK_CONTATOS.mixed],
  serialAlert: { level: 'high', activeRecords: 2 },
})

const VEICULO_HIGH_B = veiculo({
  id: 'mock-veiculo-high-b',
  role: 'owner',
  displayName: 'Patinete da Carla',
  vehicleType: 'autopropelido',
  brandName: 'Xiaomi',
  modelName: 'Pro 2',
  color: 'Branco',
  serialNumber: MOCK_SERIAIS.high,
  registrationNumber: 'RJ-E-900003',
  hasInvoice: false,
  createdAt: '2026-02-15T16:30:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'high', activeRecords: 2 },
})

const VEICULO_MEDIUM_A = veiculo({
  id: 'mock-veiculo-med-a',
  role: 'owner',
  displayName: 'Bike do Diego',
  vehicleType: 'bicicleta_eletrica',
  brandName: 'Caloi',
  modelName: 'E-Vibe',
  color: 'Azul',
  serialNumber: MOCK_SERIAIS.medium,
  registrationNumber: 'RJ-E-900004',
  hasInvoice: true,
  createdAt: '2025-09-20T09:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'medium', activeRecords: 2 },
})

const VEICULO_MEDIUM_B = veiculo({
  id: 'mock-veiculo-med-b',
  role: 'owner',
  displayName: 'Bike da Elena',
  vehicleType: 'bicicleta_eletrica',
  brandName: 'Oggi',
  modelName: 'E-Bike Hacker',
  color: 'Verde',
  serialNumber: MOCK_SERIAIS.medium,
  registrationNumber: 'RJ-E-900005',
  hasInvoice: false,
  createdAt: '2026-01-05T11:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'medium', activeRecords: 2 },
})

const VEICULO_INFO_OWN_1 = veiculo({
  id: 'mock-veiculo-info-own-1',
  role: 'owner',
  displayName: 'Ciclomotor A',
  vehicleType: 'ciclomotor',
  brandName: 'Honda',
  modelName: 'Biz 125',
  color: 'Vermelho',
  serialNumber: MOCK_SERIAIS.infoOwn,
  registrationNumber: 'RJ-E-900006',
  hasInvoice: true,
  createdAt: '2025-06-01T08:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'info', activeRecords: 2 },
})

const VEICULO_INFO_OWN_2 = veiculo({
  id: 'mock-veiculo-info-own-2',
  role: 'owner',
  displayName: 'Ciclomotor B',
  vehicleType: 'ciclomotor',
  brandName: 'Honda',
  modelName: 'Biz 125',
  color: 'Preto',
  serialNumber: MOCK_SERIAIS.infoOwn,
  registrationNumber: 'RJ-E-900007',
  hasInvoice: false,
  createdAt: '2025-12-12T12:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'info', activeRecords: 2 },
})

const VEICULO_INFO_HIST = veiculo({
  id: 'mock-veiculo-info-hist',
  role: 'owner',
  displayName: 'Bike da Gabriela',
  vehicleType: 'bicicleta_eletrica',
  brandName: 'Sense',
  modelName: 'Impulse',
  color: 'Roxo',
  serialNumber: MOCK_SERIAIS.infoHist,
  registrationNumber: 'RJ-E-900008',
  hasInvoice: true,
  createdAt: '2026-03-01T10:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'info', activeRecords: 1 },
})

const VEICULO_CONDUTOR = veiculo({
  id: 'mock-veiculo-limpo',
  role: 'conductor',
  displayName: 'Bike da Ana',
  vehicleType: 'bicicleta_eletrica',
  brandName: 'Caloi',
  modelName: 'E-Vibe',
  color: 'Preto',
  serialNumber: MOCK_SERIAIS.limpo,
  registrationNumber: 'RJ-E-900001',
  hasInvoice: true,
  createdAt: '2026-01-10T14:00:00Z',
  owner: MOCK_CONTATOS.limpo,
  conductors: [],
  serialAlert: { level: 'none', activeRecords: 1 },
})

const VEICULO_MIXED_LIMPO = veiculo({
  id: 'mock-veiculo-mixed-limpo',
  role: 'owner',
  displayName: 'Patinete da Juliana',
  vehicleType: 'autopropelido',
  brandName: 'Segway',
  modelName: 'Ninebot',
  color: 'Preto',
  serialNumber: MOCK_SERIAIS.mixedLimpo,
  registrationNumber: 'RJ-E-900009',
  hasInvoice: true,
  createdAt: '2026-02-01T09:00:00Z',
  owner: null,
  conductors: [],
  serialAlert: { level: 'none', activeRecords: 1 },
})

/** Juliana é condutora do patinete duplicado do Bruno (mesmo id/série). */
const VEICULO_MIXED_HIGH = veiculo({
  id: 'mock-veiculo-high-a',
  role: 'conductor',
  displayName: 'Patinete do Bruno',
  vehicleType: 'autopropelido',
  brandName: 'Xiaomi',
  modelName: 'Pro 2',
  color: 'Cinza',
  serialNumber: MOCK_SERIAIS.high,
  registrationNumber: 'RJ-E-900002',
  hasInvoice: false,
  createdAt: '2025-11-01T10:00:00Z',
  owner: MOCK_CONTATOS.highA,
  conductors: [],
  serialAlert: { level: 'high', activeRecords: 2 },
})

/** Respostas por CPF (11 dígitos). Ausente = 404 no BFF. */
export const MOCK_PESSOAS: ReadonlyMap<string, CadmicroPessoa> = new Map([
  [
    MOCK_CONTATOS.limpo.cpf,
    { person: MOCK_CONTATOS.limpo, vehicles: [VEICULO_LIMPO] },
  ],
  [
    MOCK_CONTATOS.highA.cpf,
    { person: MOCK_CONTATOS.highA, vehicles: [VEICULO_HIGH_A] },
  ],
  [
    MOCK_CONTATOS.highB.cpf,
    { person: MOCK_CONTATOS.highB, vehicles: [VEICULO_HIGH_B] },
  ],
  [
    MOCK_CONTATOS.mediumA.cpf,
    { person: MOCK_CONTATOS.mediumA, vehicles: [VEICULO_MEDIUM_A] },
  ],
  [
    MOCK_CONTATOS.mediumB.cpf,
    { person: MOCK_CONTATOS.mediumB, vehicles: [VEICULO_MEDIUM_B] },
  ],
  [
    MOCK_CONTATOS.infoOwn.cpf,
    {
      person: MOCK_CONTATOS.infoOwn,
      vehicles: [VEICULO_INFO_OWN_1, VEICULO_INFO_OWN_2],
    },
  ],
  [
    MOCK_CONTATOS.infoHist.cpf,
    { person: MOCK_CONTATOS.infoHist, vehicles: [VEICULO_INFO_HIST] },
  ],
  [
    MOCK_CONTATOS.conductor.cpf,
    { person: MOCK_CONTATOS.conductor, vehicles: [VEICULO_CONDUTOR] },
  ],
  [
    MOCK_CONTATOS.mixed.cpf,
    {
      person: MOCK_CONTATOS.mixed,
      vehicles: [VEICULO_MIXED_LIMPO, VEICULO_MIXED_HIGH],
    },
  ],
])

function serieVazia(serialNormalized: string): CadmicroSerie {
  return {
    serialNormalized,
    alert: {
      level: 'none',
      activeRecords: 0,
      distinctOwners: 0,
      lowConfidence: false,
    },
    records: [],
    previousRecords: [],
    truncated: false,
  }
}

const PREVIOUS_INFO_HIST: CadmicroRegistroAnterior = {
  brandName: 'Sense',
  modelName: 'Impulse',
  owner: MOCK_CONTATOS.histAnterior,
  createdAt: '2024-08-01T10:00:00Z',
  deletedAt: '2025-12-01T18:00:00Z',
}

const SERIES_BY_NORMALIZED: ReadonlyMap<string, CadmicroSerie> = new Map([
  [
    normalizeSerialNumber(MOCK_SERIAIS.limpo),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.limpo),
      alert: {
        level: 'none',
        activeRecords: 1,
        distinctOwners: 1,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_LIMPO.id,
          displayName: VEICULO_LIMPO.displayName,
          vehicleType: VEICULO_LIMPO.vehicleType,
          brandName: VEICULO_LIMPO.brandName,
          modelName: VEICULO_LIMPO.modelName,
          color: VEICULO_LIMPO.color,
          serialNumber: VEICULO_LIMPO.serialNumber,
          registrationNumber: VEICULO_LIMPO.registrationNumber,
          createdAt: VEICULO_LIMPO.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.limpo,
          conductorsCount: 1,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.high),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.high),
      alert: {
        level: 'high',
        activeRecords: 2,
        distinctOwners: 2,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_HIGH_A.id,
          displayName: VEICULO_HIGH_A.displayName,
          vehicleType: VEICULO_HIGH_A.vehicleType,
          brandName: VEICULO_HIGH_A.brandName,
          modelName: VEICULO_HIGH_A.modelName,
          color: VEICULO_HIGH_A.color,
          serialNumber: VEICULO_HIGH_A.serialNumber,
          registrationNumber: VEICULO_HIGH_A.registrationNumber,
          createdAt: VEICULO_HIGH_A.createdAt,
          firstRegistered: true,
          owner: MOCK_CONTATOS.highA,
          conductorsCount: 1,
        }),
        registro({
          vehicleId: VEICULO_HIGH_B.id,
          displayName: VEICULO_HIGH_B.displayName,
          vehicleType: VEICULO_HIGH_B.vehicleType,
          brandName: VEICULO_HIGH_B.brandName,
          modelName: VEICULO_HIGH_B.modelName,
          color: VEICULO_HIGH_B.color,
          serialNumber: VEICULO_HIGH_B.serialNumber,
          registrationNumber: VEICULO_HIGH_B.registrationNumber,
          createdAt: VEICULO_HIGH_B.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.highB,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.medium),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.medium),
      alert: {
        level: 'medium',
        activeRecords: 2,
        distinctOwners: 2,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_MEDIUM_A.id,
          displayName: VEICULO_MEDIUM_A.displayName,
          vehicleType: VEICULO_MEDIUM_A.vehicleType,
          brandName: VEICULO_MEDIUM_A.brandName,
          modelName: VEICULO_MEDIUM_A.modelName,
          color: VEICULO_MEDIUM_A.color,
          serialNumber: VEICULO_MEDIUM_A.serialNumber,
          registrationNumber: VEICULO_MEDIUM_A.registrationNumber,
          createdAt: VEICULO_MEDIUM_A.createdAt,
          firstRegistered: true,
          owner: MOCK_CONTATOS.mediumA,
          conductorsCount: 0,
        }),
        registro({
          vehicleId: VEICULO_MEDIUM_B.id,
          displayName: VEICULO_MEDIUM_B.displayName,
          vehicleType: VEICULO_MEDIUM_B.vehicleType,
          brandName: VEICULO_MEDIUM_B.brandName,
          modelName: VEICULO_MEDIUM_B.modelName,
          color: VEICULO_MEDIUM_B.color,
          serialNumber: VEICULO_MEDIUM_B.serialNumber,
          registrationNumber: VEICULO_MEDIUM_B.registrationNumber,
          createdAt: VEICULO_MEDIUM_B.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.mediumB,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.infoOwn),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.infoOwn),
      alert: {
        level: 'info',
        activeRecords: 2,
        distinctOwners: 1,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_INFO_OWN_1.id,
          displayName: VEICULO_INFO_OWN_1.displayName,
          vehicleType: VEICULO_INFO_OWN_1.vehicleType,
          brandName: VEICULO_INFO_OWN_1.brandName,
          modelName: VEICULO_INFO_OWN_1.modelName,
          color: VEICULO_INFO_OWN_1.color,
          serialNumber: VEICULO_INFO_OWN_1.serialNumber,
          registrationNumber: VEICULO_INFO_OWN_1.registrationNumber,
          createdAt: VEICULO_INFO_OWN_1.createdAt,
          firstRegistered: true,
          owner: MOCK_CONTATOS.infoOwn,
          conductorsCount: 0,
        }),
        registro({
          vehicleId: VEICULO_INFO_OWN_2.id,
          displayName: VEICULO_INFO_OWN_2.displayName,
          vehicleType: VEICULO_INFO_OWN_2.vehicleType,
          brandName: VEICULO_INFO_OWN_2.brandName,
          modelName: VEICULO_INFO_OWN_2.modelName,
          color: VEICULO_INFO_OWN_2.color,
          serialNumber: VEICULO_INFO_OWN_2.serialNumber,
          registrationNumber: VEICULO_INFO_OWN_2.registrationNumber,
          createdAt: VEICULO_INFO_OWN_2.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.infoOwn,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.infoHist),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.infoHist),
      alert: {
        level: 'info',
        activeRecords: 1,
        distinctOwners: 1,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_INFO_HIST.id,
          displayName: VEICULO_INFO_HIST.displayName,
          vehicleType: VEICULO_INFO_HIST.vehicleType,
          brandName: VEICULO_INFO_HIST.brandName,
          modelName: VEICULO_INFO_HIST.modelName,
          color: VEICULO_INFO_HIST.color,
          serialNumber: VEICULO_INFO_HIST.serialNumber,
          registrationNumber: VEICULO_INFO_HIST.registrationNumber,
          createdAt: VEICULO_INFO_HIST.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.infoHist,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [PREVIOUS_INFO_HIST],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.lowConf),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.lowConf),
      alert: {
        level: 'high',
        activeRecords: 2,
        distinctOwners: 2,
        lowConfidence: true,
      },
      records: [
        registro({
          vehicleId: 'mock-veiculo-low-a',
          displayName: 'Equipamento A',
          vehicleType: 'ciclomotor',
          brandName: 'Honda',
          modelName: 'Pop 110',
          color: 'Vermelho',
          serialNumber: MOCK_SERIAIS.lowConf,
          registrationNumber: 'RJ-E-900010',
          createdAt: '2025-01-01T10:00:00Z',
          firstRegistered: true,
          owner: MOCK_CONTATOS.highA,
          conductorsCount: 0,
        }),
        registro({
          vehicleId: 'mock-veiculo-low-b',
          displayName: 'Equipamento B',
          vehicleType: 'ciclomotor',
          brandName: 'Honda',
          modelName: 'Pop 110',
          color: 'Azul',
          serialNumber: MOCK_SERIAIS.lowConf,
          registrationNumber: 'RJ-E-900011',
          createdAt: '2025-06-01T10:00:00Z',
          firstRegistered: false,
          owner: MOCK_CONTATOS.highB,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.vazio),
    serieVazia(normalizeSerialNumber(MOCK_SERIAIS.vazio)),
  ],
  [
    normalizeSerialNumber(MOCK_SERIAIS.mixedLimpo),
    {
      serialNormalized: normalizeSerialNumber(MOCK_SERIAIS.mixedLimpo),
      alert: {
        level: 'none',
        activeRecords: 1,
        distinctOwners: 1,
        lowConfidence: false,
      },
      records: [
        registro({
          vehicleId: VEICULO_MIXED_LIMPO.id,
          displayName: VEICULO_MIXED_LIMPO.displayName,
          vehicleType: VEICULO_MIXED_LIMPO.vehicleType,
          brandName: VEICULO_MIXED_LIMPO.brandName,
          modelName: VEICULO_MIXED_LIMPO.modelName,
          color: VEICULO_MIXED_LIMPO.color,
          serialNumber: VEICULO_MIXED_LIMPO.serialNumber,
          registrationNumber: VEICULO_MIXED_LIMPO.registrationNumber,
          createdAt: VEICULO_MIXED_LIMPO.createdAt,
          firstRegistered: false,
          owner: MOCK_CONTATOS.mixed,
          conductorsCount: 0,
        }),
      ],
      previousRecords: [],
      truncated: false,
    },
  ],
])

/** Lookup por série já normalizada (A-Z0-9). Desconhecida → lista vazia / none. */
export function mockSeriePorNormalizado(
  serialNormalized: string
): CadmicroSerie {
  return (
    SERIES_BY_NORMALIZED.get(serialNormalized) ?? serieVazia(serialNormalized)
  )
}
