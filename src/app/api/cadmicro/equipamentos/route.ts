import { getMobilidadeInspectionVehicles } from '@/http-rmi/mobilidade/mobilidade'
import {
  CADMICRO_MESSAGES,
  CADMICRO_RMI_TIMEOUT_MS,
  cadmicroError,
  cadmicroJson,
  errorNameForLog,
  mapRmiStatus,
  responseForRmiException,
} from '@/lib/cadmicro-bff'
import { getMockSerie, shouldServeCadmicroMock } from '@/lib/cadmicro-mock'
import { parseSerialNumber } from '@/lib/cadmicro-params'
import { isCadmicroEnabled } from '@/lib/feature-flags'
import { toCadmicroSerie } from '@/types/cadmicro'

// A flag é lida a cada requisição: nunca pode congelar no build
export const dynamic = 'force-dynamic'

/**
 * Cadastros de um número de série (busca exata) e o alerta de duplicidade. É um
 * indício a conferir, nunca prova de furto. Não assina arquivos: a lista não
 * mostra imagens, que ficam na tela do dono.
 *
 * Com `CADMICRO_MOCK_DATA=true` devolve fixtures (sem RMI) para a demo SEOP.
 */
export async function GET(request: Request) {
  if (!isCadmicroEnabled()) {
    return cadmicroError(CADMICRO_MESSAGES.notFoundResource, 404)
  }

  const serial = parseSerialNumber(
    new URL(request.url).searchParams.get('serie')
  )
  if (!serial) return cadmicroError(CADMICRO_MESSAGES.invalidSerial, 400)

  if (shouldServeCadmicroMock()) {
    return cadmicroJson(getMockSerie(serial))
  }

  try {
    const response = await getMobilidadeInspectionVehicles(
      { serial_number: serial },
      { signal: AbortSignal.timeout(CADMICRO_RMI_TIMEOUT_MS) }
    )

    // O contrato lista os status; o gateway pode devolver outros
    const status: number = response.status
    if (status !== 200) {
      console.warn('CadMicro: consulta de série recusada pelo RMI', { status })
      const mapped = mapRmiStatus(status, {
        invalid: CADMICRO_MESSAGES.invalidSerial,
      })
      return cadmicroError(mapped.message, mapped.status)
    }

    const serie = toCadmicroSerie(
      response.data as Parameters<typeof toCadmicroSerie>[0]
    )
    if (!serie) {
      console.error('CadMicro: resposta de série inválida do RMI')
      return cadmicroError(CADMICRO_MESSAGES.generic, 502)
    }
    return cadmicroJson(serie)
  } catch (error) {
    console.error('CadMicro: falha ao consultar série', {
      error: errorNameForLog(error),
    })
    return responseForRmiException(error)
  }
}
