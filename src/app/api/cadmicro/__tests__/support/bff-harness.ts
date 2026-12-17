/**
 * Apoio dos testes do BFF do CadMicro: resolve os módulos de `src/` em Node
 * puro e troca o client do RMI, o `@google-cloud/storage` e (se preciso) o
 * `next/server` por versões sintéticas. Os handlers e os módulos de `src/lib`
 * são os de verdade. Nada de rede, de credenciais nem de dados pessoais reais.
 */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const SRC_ROOT = new URL('../../../../../', import.meta.url)

// CPFs sintéticos (dígitos verificadores válidos, sem titular real)
export const CPF = '52998224725'
export const CPF_MASKED = '529.982.247-25'
export const OWNER_CPF = '11144477735'
export const BUCKET = 'bucket-sintetico-staging'
export const UUID_A = '0f8fad5b-d9cb-469f-a165-70867728950e'
export const UUID_B = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d'
export const UUID_C = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a'

export function objectUrl(
  cpf: string,
  kind: 'serial' | 'vehicle' | 'invoice',
  file = `${UUID_A}.png`,
  bucket = BUCKET
): string {
  return `https://storage.googleapis.com/${bucket}/mobilidade/${cpf}/${kind}/${file}`
}

export interface RmiCall {
  fn: 'people' | 'vehicles'
  /** CPF ou nº de série repassado ao RMI. */
  arg: string
  options: RequestInit | undefined
}

export interface Harness {
  calls: RmiCall[]
  /** Respostas do RMI (ou exceção, se a função lançar). */
  people: (cpf: string, options?: RequestInit) => unknown
  vehicles: (
    params: { serial_number: string },
    options?: RequestInit
  ) => unknown
  /** Objetos assinados pelo `Storage` sintético. */
  signed: { bucket: string; path: string; options: Record<string, unknown> }[]
  storageOptions: unknown[]
  signFails: boolean
  storageConstructorFails: boolean
}

declare global {
  // eslint-disable-next-line no-var
  var __cadmicro: Harness
}

const harness: Harness = {
  calls: [],
  people: () => ({ status: 200, data: { person: {}, vehicles: [] } }),
  vehicles: () => ({ status: 200, data: {} }),
  signed: [],
  storageOptions: [],
  signFails: false,
  storageConstructorFails: false,
}
globalThis.__cadmicro = harness

/** Volta o harness ao estado inicial, mantendo o mesmo objeto (as referências valem). */
export function resetHarness(): Harness {
  harness.calls = []
  harness.people = () => ({ status: 200, data: { person: {}, vehicles: [] } })
  harness.vehicles = () => ({ status: 200, data: {} })
  harness.signed = []
  harness.storageOptions = []
  harness.signFails = false
  harness.storageConstructorFails = false
  return harness
}

function moduleUrl(source: string): string {
  return `data:text/javascript,${encodeURIComponent(source)}`
}

const STUBS: Record<string, string> = {
  '@/http-rmi/mobilidade/mobilidade': moduleUrl(`
    export async function getMobilidadeInspectionPeopleCpf(cpf, options) {
      const h = globalThis.__cadmicro
      h.calls.push({ fn: 'people', arg: cpf, options })
      return h.people(cpf, options)
    }
    export async function getMobilidadeInspectionVehicles(params, options) {
      const h = globalThis.__cadmicro
      h.calls.push({ fn: 'vehicles', arg: params.serial_number, options })
      return h.vehicles(params, options)
    }
  `),
  '@google-cloud/storage': moduleUrl(`
    export class Storage {
      constructor(options) {
        const h = globalThis.__cadmicro
        if (h.storageConstructorFails) throw new Error('chave inválida')
        h.storageOptions.push(options)
      }
      bucket(bucket) {
        const file = path => ({
          getSignedUrl: async options => {
            const h = globalThis.__cadmicro
            if (h.signFails) throw new Error('falha ao assinar ' + path)
            h.signed.push({ bucket, path, options })
            return ['https://assinada.test/' + bucket + '/' + path + '?X-Goog-Signature=assinatura']
          },
        })
        return { file }
      }
    }
  `),
}

let registered = false

export function registerBffHooks(): void {
  if (registered) return
  registered = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const stub = STUBS[specifier]
      if (stub) return { url: stub, shortCircuit: true }
      if (specifier === 'next/server') {
        return nextResolve('next/server.js', context)
      }
      if (specifier.startsWith('@/')) {
        return nextResolve(
          new URL(`${specifier.slice(2)}.ts`, SRC_ROOT).href,
          context
        )
      }
      if (
        specifier.startsWith('.') &&
        !/\.[cm]?[jt]s$/.test(specifier) &&
        context.parentURL?.startsWith(SRC_ROOT.href)
      ) {
        for (const suffix of ['.ts', '/index.ts']) {
          const target = new URL(`${specifier}${suffix}`, context.parentURL)
          if (existsSync(fileURLToPath(target))) {
            return nextResolve(target.href, context)
          }
        }
      }
      return nextResolve(specifier, context)
    },
  })
}

/** Variáveis do GCS do portal (valores sintéticos) para os testes de assinatura. */
export function setGcsEnv(): void {
  process.env.GCS_BUCKET_NAME = BUCKET
  process.env.GCS_CLIENT_EMAIL =
    'portal@projeto-sintetico.iam.gserviceaccount.com'
  process.env.GCS_PRIVATE_KEY =
    '-----BEGIN KEY-----\\nsintetica\\n-----END KEY-----'
}

export function clearGcsEnv(): void {
  Reflect.deleteProperty(process.env, 'GCS_BUCKET_NAME')
  Reflect.deleteProperty(process.env, 'GCS_CLIENT_EMAIL')
  Reflect.deleteProperty(process.env, 'GCS_PRIVATE_KEY')
}

export function params(cpf: string): { params: Promise<{ cpf: string }> } {
  return { params: Promise.resolve({ cpf }) }
}

/** Resposta do client Orval: `{ status, data }`. */
export function rmi(status: number, data: unknown) {
  return { status, data, headers: new Headers() }
}

/** URL assinada de PDF no formato que o portal emite (valores sintéticos). */
export function signedPdfUrl(
  cpf: string,
  kind: 'serial' | 'vehicle' | 'invoice' = 'invoice',
  options: { bucket?: string; date?: Date; file?: string } = {}
): string {
  const date = options.date ?? new Date()
  const stamp = date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const email = 'portal@projeto-sintetico.iam.gserviceaccount.com'
  const query = new URLSearchParams({
    'X-Goog-Algorithm': 'GOOG4-RSA-SHA256',
    'X-Goog-Credential': `${email}/${stamp.slice(0, 8)}/auto/storage/goog4_request`,
    'X-Goog-Date': stamp,
    'X-Goog-Expires': '900',
    'X-Goog-SignedHeaders': 'host',
    'X-Goog-Signature': 'abcdef0123456789',
  })
  return `https://storage.googleapis.com/${options.bucket ?? BUCKET}/mobilidade/${cpf}/${kind}/${options.file ?? `${UUID_C}.pdf`}?${query}`
}
