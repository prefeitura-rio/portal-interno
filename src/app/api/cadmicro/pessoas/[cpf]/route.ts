import { getMobilidadeInspectionPeopleCpf } from '@/http-rmi/mobilidade/mobilidade'
import {
  CADMICRO_MESSAGES,
  CADMICRO_RMI_TIMEOUT_MS,
  cadmicroError,
  cadmicroJson,
  errorNameForLog,
  mapRmiStatus,
  responseForRmiException,
} from '@/lib/cadmicro-bff'
import { signCadmicroVeiculos } from '@/lib/cadmicro-files'
import { getCadmicroSigningContext } from '@/lib/cadmicro-gcs'
import { getMockPessoa, shouldServeCadmicroMock } from '@/lib/cadmicro-mock'
import { parseCpf } from '@/lib/cadmicro-params'
import { isCadmicroEnabled } from '@/lib/feature-flags'
import { toCadmicroPessoaOrigem } from '@/types/cadmicro'
import type { CadmicroPessoa } from '@/types/cadmicro'

// A flag é lida a cada requisição: nunca pode congelar no build
export const dynamic = 'force-dynamic'

/**
 * Pessoa e equipamentos vinculados ao CPF, para a fiscalização da SEOP. As URLs
 * de arquivo do GCS chegam ao navegador só assinadas (15 min): a URL crua nunca
 * sai daqui, e uma URL fora do padrão nunca é assinada.
 *
 * Com `CADMICRO_MOCK_DATA=true` devolve fixtures (sem RMI/GCS) para a demo SEOP.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ cpf: string }> }
) {
  if (!isCadmicroEnabled()) {
    return cadmicroError(CADMICRO_MESSAGES.notFoundResource, 404)
  }

  const cpf = parseCpf((await params).cpf)
  if (!cpf) return cadmicroError(CADMICRO_MESSAGES.invalidCpf, 400)

  if (shouldServeCadmicroMock()) {
    const mock = getMockPessoa(cpf)
    if (!mock) {
      return cadmicroError(CADMICRO_MESSAGES.personNotFound, 404)
    }
    return cadmicroJson(mock)
  }

  try {
    const response = await getMobilidadeInspectionPeopleCpf(cpf, {
      signal: AbortSignal.timeout(CADMICRO_RMI_TIMEOUT_MS),
    })

    // O contrato lista os status; o gateway pode devolver outros
    const status: number = response.status
    if (status !== 200) {
      console.warn('CadMicro: consulta de pessoa recusada pelo RMI', { status })
      const mapped = mapRmiStatus(status, {
        invalid: CADMICRO_MESSAGES.invalidCpf,
        notFound: CADMICRO_MESSAGES.personNotFound,
      })
      return cadmicroError(mapped.message, mapped.status)
    }

    const pessoa = toCadmicroPessoaOrigem(
      response.data as Parameters<typeof toCadmicroPessoaOrigem>[0],
      cpf
    )
    if (!pessoa) {
      console.error('CadMicro: resposta de pessoa inválida do RMI')
      return cadmicroError(CADMICRO_MESSAGES.generic, 502)
    }

    const body: CadmicroPessoa = {
      person: pessoa.person,
      vehicles: await signCadmicroVeiculos(pessoa.vehicles, {
        personCpf: cpf,
        context: getCadmicroSigningContext(),
      }),
    }
    return cadmicroJson(body)
  } catch (error) {
    console.error('CadMicro: falha ao consultar pessoa', {
      error: errorNameForLog(error),
    })
    return responseForRmiException(error)
  }
}
