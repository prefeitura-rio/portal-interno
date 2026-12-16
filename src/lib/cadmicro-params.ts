/**
 * CadMicro: validação e normalização dos parâmetros de busca.
 *
 * A busca é sempre exata: CPF completo e válido, ou número de série completo.
 * Não existe busca parcial. As regras do nº de série espelham as do app-rmi
 * (`ValidateVehicleSerialNumber`) e do formulário do superapp.
 *
 * Módulo puro, usado no servidor (BFF) e no navegador (formulário e hook).
 */
import { cleanCPF, validateCPF } from '@/lib/cpf-validator'

export const CADMICRO_SERIAL_MIN_LENGTH = 4
export const CADMICRO_SERIAL_MAX_LENGTH = 40

const SERIAL_PATTERN = /^[A-Za-z0-9-]+$/
// CPF digitado: só dígitos e a máscara (ponto e hífen), com espaço nas pontas
const CPF_INPUT_PATTERN = /^\s*[\d.-]+\s*$/

/** Modo de busca da tela: por CPF ou por número de série. */
export const CADMICRO_MODOS = ['cpf', 'serie'] as const
export type CadmicroModo = (typeof CADMICRO_MODOS)[number]

/** Filtro de vínculo (aplicado no portal sobre os equipamentos da pessoa). */
export const CADMICRO_VINCULOS = ['todos', 'proprietario', 'condutor'] as const
export type CadmicroVinculo = (typeof CADMICRO_VINCULOS)[number]

export const CADMICRO_VINCULO_LABELS: Readonly<
  Record<CadmicroVinculo, string>
> = {
  todos: 'Todos',
  proprietario: 'Proprietário',
  condutor: 'Condutor',
}

/**
 * CPF completo e válido (dígitos verificadores), com ou sem máscara. Devolve só
 * os 11 dígitos, ou `null` se o valor não for um CPF válido.
 */
export function parseCpf(value: unknown): string | null {
  if (typeof value !== 'string' || !CPF_INPUT_PATTERN.test(value)) return null
  const digits = cleanCPF(value)
  return validateCPF(digits) ? digits : null
}

/**
 * Número de série como o RMI aceita: após o `trim`, de 4 a 40 caracteres entre
 * letras ASCII, dígitos e hífen, com ao menos uma letra ou dígito. Devolve o
 * valor sem espaços nas pontas (a normalização é do servidor), ou `null`.
 */
export function parseSerialNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const serial = value.trim()
  if (
    serial.length < CADMICRO_SERIAL_MIN_LENGTH ||
    serial.length > CADMICRO_SERIAL_MAX_LENGTH
  ) {
    return null
  }
  if (!SERIAL_PATTERN.test(serial)) return null
  if (normalizeSerialNumber(serial) === '') return null
  return serial
}

/**
 * Forma de comparação do nº de série, igual à do RMI: maiúsculas e só A-Z e
 * 0-9 (`ab-123` e `AB123` são o mesmo equipamento; O/0 e I/1 não se unem).
 */
export function normalizeSerialNumber(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Tira do que foi digitado tudo que não é letra, dígito ou hífen. */
export function sanitizeSerialInput(value: string): string {
  return value
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, CADMICRO_SERIAL_MAX_LENGTH)
}

export function parseVinculo(value: unknown): CadmicroVinculo {
  return (CADMICRO_VINCULOS as readonly unknown[]).includes(value)
    ? (value as CadmicroVinculo)
    : 'todos'
}

export function parseModo(value: unknown): CadmicroModo {
  return (CADMICRO_MODOS as readonly unknown[]).includes(value)
    ? (value as CadmicroModo)
    : 'cpf'
}

/**
 * Restringe os equipamentos ao vínculo escolhido. `role` é o da API:
 * `owner` (proprietário) ou `conductor` (condutor aceito).
 */
export function filterByVinculo<T extends { role: 'owner' | 'conductor' }>(
  vehicles: readonly T[],
  vinculo: CadmicroVinculo
): T[] {
  if (vinculo === 'todos') return [...vehicles]
  const role = vinculo === 'proprietario' ? 'owner' : 'conductor'
  return vehicles.filter(vehicle => vehicle.role === role)
}

/**
 * Política de nova tentativa das consultas: uma vez, só para erro de rede
 * (sem status) ou 5xx. Erros 4xx (CPF inválido, sem permissão, sem
 * equipamento) não se repetem, e cada tentativa é uma leitura na auditoria.
 */
export function shouldRetryCadmicroQuery(
  failureCount: number,
  status: number | null
): boolean {
  return (status === null || status >= 500) && failureCount < 1
}
