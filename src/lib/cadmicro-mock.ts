/**
 * Lookup dos fixtures do CadMicro. Só o BFF importa este módulo; a UI usa
 * `DEMO_CASES` (de `cadmicro-mock-data`) via o banner de demonstração.
 */
import { MOCK_PESSOAS, mockSeriePorNormalizado } from '@/lib/cadmicro-mock-data'
import { normalizeSerialNumber } from '@/lib/cadmicro-params'
import { isCadmicroMockEnabled } from '@/lib/feature-flags'
import type { CadmicroPessoa, CadmicroSerie } from '@/types/cadmicro'

export {
  DEMO_CASES,
  MOCK_CONTATOS,
  MOCK_SERIAIS,
} from '@/lib/cadmicro-mock-data'
export type { CadmicroDemoCase } from '@/lib/cadmicro-mock-data'

/**
 * Pessoa fictícia pelo CPF (11 dígitos). `null` se o CPF não está no catálogo
 * (o BFF responde 404, como o RMI). Só chamar com o mock ligado.
 */
export function getMockPessoa(cpf: string): CadmicroPessoa | null {
  return MOCK_PESSOAS.get(cpf) ?? null
}

/**
 * Série fictícia pelo número digitado (já validado por `parseSerialNumber`).
 * Número desconhecido → lista vazia e alerta `none`, como o RMI.
 */
export function getMockSerie(serial: string): CadmicroSerie {
  return mockSeriePorNormalizado(normalizeSerialNumber(serial))
}

/** Atalho: mock ligado e o módulo CadMicro também (quem chama já checou a flag). */
export function shouldServeCadmicroMock(): boolean {
  return isCadmicroMockEnabled()
}
