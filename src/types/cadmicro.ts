/**
 * CadMicro: tipos estritos e conversores do retorno do Orval.
 *
 * Os models gerados em `src/http-rmi` têm todos os campos opcionais (o Swagger
 * não marca nada como obrigatório) e o retorno das funções é uma união por
 * status. Aqui o dado vira um tipo sem `undefined`: texto ausente vira `''`,
 * lista ausente vira `[]`, número ausente vira `0` e nível desconhecido vira
 * `'none'`. Item sem o que a tela precisa para funcionar (id do equipamento,
 * vínculo conhecido) é descartado.
 *
 * Só `import type`: este módulo roda no servidor e no navegador, e o teste o
 * carrega com `node --experimental-strip-types`.
 */
import type {
  ModelsInspectionContact,
  ModelsInspectionPersonResponse,
  ModelsInspectionPreviousRecord,
  ModelsInspectionSerialRecord,
  ModelsInspectionSerialResponse,
  ModelsInspectionVehicle,
} from '@/http-rmi/models'

export type CadmicroFileKind = 'serial' | 'vehicle' | 'invoice'
export type CadmicroRole = 'owner' | 'conductor'
export type CadmicroAlertLevel = 'high' | 'medium' | 'info' | 'none'
export type CadmicroVehicleType =
  | 'bicicleta_eletrica'
  | 'autopropelido'
  | 'ciclomotor'

export interface CadmicroContato {
  cpf: string
  name: string
  phone: string
  email: string
}

export interface CadmicroAlertaVeiculo {
  level: CadmicroAlertLevel
  activeRecords: number
}

/** Arquivo como o RMI informa: URL estável do objeto, ainda sem assinatura. */
export interface CadmicroArquivoOrigem {
  url: string
  fileName: string
}

/**
 * Arquivo como o navegador recebe. A URL crua do GCS nunca sai do servidor:
 * ou vai assinada (15 min), ou o arquivo vai como indisponível ou ausente.
 */
export type CadmicroArquivo =
  | {
      status: 'disponivel'
      signedUrl: string
      fileName: string
      isPdf: boolean
    }
  | { status: 'indisponivel' }
  | { status: 'ausente' }

interface CadmicroVeiculoBase {
  id: string
  role: CadmicroRole
  displayName: string
  vehicleType: CadmicroVehicleType | null
  brandName: string
  modelName: string
  color: string
  serialNumber: string
  registrationNumber: string
  hasInvoice: boolean
  createdAt: string
  /** Só vem preenchido quando a pessoa é condutora. */
  owner: CadmicroContato | null
  /** Só vem preenchida quando a pessoa é dona (condutores aceitos). */
  conductors: CadmicroContato[]
  serialAlert: CadmicroAlertaVeiculo
}

/** Equipamento no servidor, antes de assinar os arquivos. */
export interface CadmicroVeiculoOrigem extends CadmicroVeiculoBase {
  files: Record<CadmicroFileKind, CadmicroArquivoOrigem | null>
}

/** Equipamento como o BFF responde ao navegador. */
export interface CadmicroVeiculo extends CadmicroVeiculoBase {
  files: Record<CadmicroFileKind, CadmicroArquivo>
}

export interface CadmicroPessoaOrigem {
  person: CadmicroContato
  vehicles: CadmicroVeiculoOrigem[]
}

/** Resposta de `GET /api/cadmicro/pessoas/{cpf}`. */
export interface CadmicroPessoa {
  person: CadmicroContato
  vehicles: CadmicroVeiculo[]
}

export interface CadmicroAlertaSerie {
  level: CadmicroAlertLevel
  activeRecords: number
  distinctOwners: number
  /** Nº de série pouco confiável: caractere repetido ou mais de 5 cadastros. */
  lowConfidence: boolean
}

export interface CadmicroRegistroSerie {
  vehicleId: string
  displayName: string
  vehicleType: CadmicroVehicleType | null
  brandName: string
  modelName: string
  color: string
  serialNumber: string
  registrationNumber: string
  createdAt: string
  /** Cadastro ativo mais antigo; só marcado quando há mais de um ativo. */
  firstRegistered: boolean
  owner: CadmicroContato
  conductorsCount: number
}

export interface CadmicroRegistroAnterior {
  brandName: string
  modelName: string
  owner: CadmicroContato
  createdAt: string
  deletedAt: string
}

/** Resposta de `GET /api/cadmicro/equipamentos?serie=`. */
export interface CadmicroSerie {
  serialNormalized: string
  alert: CadmicroAlertaSerie
  records: CadmicroRegistroSerie[]
  previousRecords: CadmicroRegistroAnterior[]
  truncated: boolean
}

const ALERT_LEVELS: readonly CadmicroAlertLevel[] = [
  'high',
  'medium',
  'info',
  'none',
]
const VEHICLE_TYPES: readonly CadmicroVehicleType[] = [
  'bicicleta_eletrica',
  'autopropelido',
  'ciclomotor',
]

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asList<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : []
}

export function toAlertLevel(value: unknown): CadmicroAlertLevel {
  return ALERT_LEVELS.includes(value as CadmicroAlertLevel)
    ? (value as CadmicroAlertLevel)
    : 'none'
}

function toVehicleType(value: unknown): CadmicroVehicleType | null {
  return VEHICLE_TYPES.includes(value as CadmicroVehicleType)
    ? (value as CadmicroVehicleType)
    : null
}

export function toContato(
  contact: ModelsInspectionContact | null | undefined
): CadmicroContato {
  const source = asObject(contact)
  return {
    cpf: asText(source?.cpf),
    name: asText(source?.name),
    phone: asText(source?.phone),
    email: asText(source?.email),
  }
}

function toContatoOuNulo(
  contact: ModelsInspectionContact | null | undefined
): CadmicroContato | null {
  const converted = toContato(contact)
  return converted.cpf || converted.name || converted.phone || converted.email
    ? converted
    : null
}

function toArquivoOrigem(
  url: string | null | undefined,
  fileName: string | undefined
): CadmicroArquivoOrigem | null {
  const trimmed = asText(url).trim()
  return trimmed ? { url: trimmed, fileName: asText(fileName) } : null
}

function toVeiculoOrigem(
  vehicle: ModelsInspectionVehicle | null | undefined
): CadmicroVeiculoOrigem | null {
  if (!vehicle) return null
  const id = asText(vehicle.id)
  const role = vehicle.role
  if (!id || (role !== 'owner' && role !== 'conductor')) return null

  return {
    id,
    role,
    displayName: asText(vehicle.display_name),
    vehicleType: toVehicleType(vehicle.vehicle_type),
    brandName: asText(vehicle.brand_name),
    modelName: asText(vehicle.model_name),
    color: asText(vehicle.color),
    serialNumber: asText(vehicle.serial_number),
    registrationNumber: asText(vehicle.registration_number),
    hasInvoice: vehicle.has_invoice === true,
    createdAt: asText(vehicle.created_at),
    owner: toContatoOuNulo(vehicle.owner),
    conductors: asList(vehicle.conductors).map(toContato),
    serialAlert: {
      level: toAlertLevel(vehicle.serial_alert?.level),
      activeRecords: asCount(vehicle.serial_alert?.active_records),
    },
    files: {
      serial: toArquivoOrigem(
        vehicle.serial_number_photo_url,
        vehicle.serial_number_photo_file_name
      ),
      vehicle: toArquivoOrigem(
        vehicle.vehicle_photo_url,
        vehicle.vehicle_photo_file_name
      ),
      invoice: toArquivoOrigem(
        vehicle.invoice_photo_url,
        vehicle.invoice_photo_file_name
      ),
    },
  }
}

/**
 * Converte a resposta 200 de `GET /mobilidade/inspection/people/{cpf}`.
 * Devolve `null` quando o corpo não é o esperado (sem `person`): o BFF trata
 * como resposta inválida do RMI. `fallbackCpf` é o CPF consultado, usado se o
 * RMI não devolver o da pessoa.
 */
export function toCadmicroPessoaOrigem(
  data: ModelsInspectionPersonResponse | null | undefined,
  fallbackCpf: string
): CadmicroPessoaOrigem | null {
  const source = asObject(data)
  if (!source || !asObject(source.person)) return null

  const person = toContato(source.person as ModelsInspectionContact)
  return {
    person: { ...person, cpf: person.cpf || fallbackCpf },
    vehicles: asList(source.vehicles as ModelsInspectionVehicle[] | undefined)
      .map(toVeiculoOrigem)
      .filter((vehicle): vehicle is CadmicroVeiculoOrigem => vehicle !== null),
  }
}

function toRegistroSerie(
  record: ModelsInspectionSerialRecord | null | undefined
): CadmicroRegistroSerie | null {
  if (!record) return null
  const vehicleId = asText(record.vehicle_id)
  if (!vehicleId) return null

  return {
    vehicleId,
    displayName: asText(record.display_name),
    vehicleType: toVehicleType(record.vehicle_type),
    brandName: asText(record.brand_name),
    modelName: asText(record.model_name),
    color: asText(record.color),
    serialNumber: asText(record.serial_number),
    registrationNumber: asText(record.registration_number),
    createdAt: asText(record.created_at),
    firstRegistered: record.first_registered === true,
    owner: toContato(record.owner),
    conductorsCount: asCount(record.conductors_count),
  }
}

function toRegistroAnterior(
  record: ModelsInspectionPreviousRecord | null | undefined
): CadmicroRegistroAnterior | null {
  if (!asObject(record)) return null
  return {
    brandName: asText(record?.brand_name),
    modelName: asText(record?.model_name),
    owner: toContato(record?.owner),
    createdAt: asText(record?.created_at),
    deletedAt: asText(record?.deleted_at),
  }
}

/**
 * Converte a resposta 200 de `GET /mobilidade/inspection/vehicles`. Um nº de
 * série sem cadastro vem com listas vazias e nível `none`. Devolve `null` se o
 * corpo não for um objeto.
 */
export function toCadmicroSerie(
  data: ModelsInspectionSerialResponse | null | undefined
): CadmicroSerie | null {
  const source = asObject(data)
  if (!source) return null

  const alert = asObject(source.alert)
  return {
    serialNormalized: asText(source.serial_number_normalized),
    alert: {
      level: toAlertLevel(alert?.level),
      activeRecords: asCount(alert?.active_records),
      distinctOwners: asCount(alert?.distinct_owners),
      lowConfidence: alert?.low_confidence === true,
    },
    records: asList(
      source.records as ModelsInspectionSerialRecord[] | undefined
    )
      .map(toRegistroSerie)
      .filter((record): record is CadmicroRegistroSerie => record !== null),
    previousRecords: asList(
      source.previous_records as ModelsInspectionPreviousRecord[] | undefined
    )
      .map(toRegistroAnterior)
      .filter((record): record is CadmicroRegistroAnterior => record !== null),
    truncated: source.truncated === true,
  }
}
