/**
 * CadMicro: validação das URLs de arquivo do GCS antes de assinar a leitura.
 *
 * O RMI devolve a URL estável do objeto (sem assinatura). Quem assina é o BFF
 * do portal, com a service account do portal; por isso ele só pode assinar o
 * que tem o formato exato dos uploads do superapp, no bucket configurado e na
 * pasta do dono do equipamento. Qualquer outra URL nunca é assinada.
 *
 * Módulo puro (sem rede e sem credenciais): testável sem GCS. A assinatura em
 * si é injetada (`CadmicroReadSigner`); a de verdade está em `cadmicro-gcs.ts`.
 */

import type {
  CadmicroArquivo,
  CadmicroArquivoOrigem,
  CadmicroVeiculo,
  CadmicroVeiculoOrigem,
} from '@/types/cadmicro'

export const CADMICRO_FILE_KINDS = ['serial', 'vehicle', 'invoice'] as const
export type CadmicroFileKind = (typeof CADMICRO_FILE_KINDS)[number]

export const CADMICRO_GCS_HOST = 'storage.googleapis.com'
export const CADMICRO_PATH_PREFIX = 'mobilidade'

/** Validade da URL assinada de leitura: 15 minutos. */
export const CADMICRO_SIGNED_URL_TTL_MS = 15 * 60 * 1000

const MAX_URL_LENGTH = 2048
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/
const CPF_DIGITS_PATTERN = /^\d{11}$/
// Sem a flag `i`: prefixo, tipo e extensão são sempre minúsculos nos uploads;
// só o UUID aceita hexadecimal em maiúsculas
const OBJECT_PATTERN =
  /^mobilidade\/(\d{11})\/(serial|vehicle|invoice)\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(png|jpg|pdf)$/

export interface ParsedCadmicroFileUrl {
  /** Caminho do objeto dentro do bucket: `mobilidade/<cpf>/<tipo>/<uuid>.<ext>`. */
  objectPath: string
  cpf: string
  kind: CadmicroFileKind
  isPdf: boolean
}

export interface CadmicroFileUrlExpectations {
  /** Bucket configurado no portal (`GCS_BUCKET_NAME`). */
  bucket: string
  /** CPF (11 dígitos) da pasta onde o arquivo deve estar: o do dono do equipamento. */
  expectedCpf: string
  /** Campo de origem da URL: foto do nº de série, do equipamento ou nota fiscal. */
  expectedKind: CadmicroFileKind
}

export function isCadmicroFileKind(value: unknown): value is CadmicroFileKind {
  return (
    typeof value === 'string' &&
    (CADMICRO_FILE_KINDS as readonly string[]).includes(value)
  )
}

/**
 * Valida a URL crua de um arquivo e devolve o caminho do objeto, ou `null` se
 * ela não for exatamente o que o superapp grava.
 *
 * Exige: `https`, host exato `storage.googleapis.com` (sem porta nem usuário),
 * o bucket configurado, o prefixo `mobilidade/`, o CPF e o tipo esperados, nome
 * `<uuid>.<png|jpg|pdf>`, e nada de query, fragmento, `..`, `//` ou `%`: a URL
 * precisa ser idêntica à sua forma canônica.
 */
export function parseCadmicroFileUrl(
  url: unknown,
  { bucket, expectedCpf, expectedKind }: CadmicroFileUrlExpectations
): ParsedCadmicroFileUrl | null {
  if (typeof url !== 'string' || url.length === 0) return null
  if (url.length > MAX_URL_LENGTH) return null
  if (!BUCKET_PATTERN.test(bucket)) return null
  if (!CPF_DIGITS_PATTERN.test(expectedCpf)) return null
  if (!isCadmicroFileKind(expectedKind)) return null

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:') return null
  if (parsed.hostname !== CADMICRO_GCS_HOST) return null
  if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') {
    return null
  }
  if (parsed.search !== '' || parsed.hash !== '') return null

  // A forma canônica elimina `..`, `%2e`, `\`, host em maiúsculas, `?` e `#`
  // vazios e qualquer outra variação que o parser do URL normaliza sozinho
  if (url !== `https://${CADMICRO_GCS_HOST}${parsed.pathname}`) return null

  const bucketPrefix = `/${bucket}/`
  if (!parsed.pathname.startsWith(bucketPrefix)) return null

  const objectPath = parsed.pathname.slice(bucketPrefix.length)
  const match = OBJECT_PATTERN.exec(objectPath)
  if (!match) return null

  const [, cpf, kind, extension] = match
  if (cpf !== expectedCpf) return null
  if (kind !== expectedKind) return null

  return {
    objectPath,
    cpf,
    kind: expectedKind,
    isPdf: extension === 'pdf',
  }
}

/**
 * Assina a leitura de um objeto do bucket. Devolve a URL assinada, ou `null` se
 * não der para assinar (sem credenciais, falha do GCS). Nunca lança e nunca
 * registra o caminho do objeto, que leva o CPF do dono.
 */
export type CadmicroReadSigner = (objectPath: string) => Promise<string | null>

export interface CadmicroFileSigningContext {
  /** Bucket configurado; `null` quando o portal está sem credenciais do GCS. */
  bucket: string | null
  /** Assinador; `null` quando o portal está sem credenciais do GCS. */
  sign: CadmicroReadSigner | null
}

const MAX_FILE_NAME_LENGTH = 200

function fileNameOf(origem: CadmicroArquivoOrigem, objectPath: string): string {
  const name = origem.fileName.trim().slice(0, MAX_FILE_NAME_LENGTH)
  return name || (objectPath.split('/').pop() ?? '')
}

/**
 * Transforma um arquivo "de origem" (URL crua) no que o navegador pode receber.
 *
 * - Sem URL: `ausente`, exceto a nota fiscal de quem declarou ter nota, que
 *   fica `indisponivel` (o dado deveria existir).
 * - URL fora do padrão, CPF da pasta diferente do dono, sem credenciais ou com
 *   falha na assinatura: `indisponivel`. URL inválida nunca é assinada.
 */
export async function resolveCadmicroArquivo(
  origem: CadmicroArquivoOrigem | null,
  {
    kind,
    expectedCpf,
    hasInvoice,
    context,
  }: {
    kind: CadmicroFileKind
    expectedCpf: string
    hasInvoice: boolean
    context: CadmicroFileSigningContext
  }
): Promise<CadmicroArquivo> {
  if (!origem) {
    return kind === 'invoice' && hasInvoice
      ? { status: 'indisponivel' }
      : { status: 'ausente' }
  }

  const { bucket, sign } = context
  if (!bucket || !sign) return { status: 'indisponivel' }

  const parsed = parseCadmicroFileUrl(origem.url, {
    bucket,
    expectedCpf,
    expectedKind: kind,
  })
  if (!parsed) return { status: 'indisponivel' }

  let signedUrl: string | null
  try {
    signedUrl = await sign(parsed.objectPath)
  } catch {
    return { status: 'indisponivel' }
  }
  if (!signedUrl) return { status: 'indisponivel' }

  return {
    status: 'disponivel',
    signedUrl,
    fileName: fileNameOf(origem, parsed.objectPath),
    isPdf: parsed.isPdf,
  }
}

/**
 * Assina os arquivos de todos os equipamentos da pessoa. A pasta do arquivo é
 * a do dono: o CPF consultado, quando a pessoa é dona, ou o de `owner.cpf`,
 * quando é condutora (sem ele, nenhum arquivo do equipamento é assinado).
 */
export async function signCadmicroVeiculos(
  vehicles: readonly CadmicroVeiculoOrigem[],
  {
    personCpf,
    context,
  }: { personCpf: string; context: CadmicroFileSigningContext }
): Promise<CadmicroVeiculo[]> {
  return Promise.all(
    vehicles.map(async vehicle => {
      const { files, ...rest } = vehicle
      const expectedCpf =
        vehicle.role === 'owner'
          ? personCpf
          : (vehicle.owner?.cpf ?? '').replace(/\D/g, '')

      const resolved = await Promise.all(
        CADMICRO_FILE_KINDS.map(
          async kind =>
            [
              kind,
              await resolveCadmicroArquivo(files[kind], {
                kind,
                expectedCpf,
                hasInvoice: vehicle.hasInvoice,
                context,
              }),
            ] as const
        )
      )

      return {
        ...rest,
        files: Object.fromEntries(resolved) as CadmicroVeiculo['files'],
      }
    })
  )
}
