/**
 * CadMicro: assinatura de leitura (V4) dos arquivos do bucket, só no servidor.
 *
 * Usa a service account do portal (`GCS_CLIENT_EMAIL` / `GCS_PRIVATE_KEY`) no
 * bucket `GCS_BUCKET_NAME`, o mesmo do superapp. A assinatura é local (RSA com
 * a chave privada), sem chamada de rede. Sem credenciais, o portal segue de pé
 * e os arquivos aparecem como indisponíveis.
 *
 * Nada aqui registra o caminho do objeto: ele leva o CPF do dono.
 */
import {
  CADMICRO_SIGNED_URL_TTL_MS,
  type CadmicroFileSigningContext,
  type CadmicroReadSigner,
} from '@/lib/cadmicro-files'
import { Storage } from '@google-cloud/storage'

interface CadmicroGcsConfig {
  bucket: string
  clientEmail: string
  privateKey: string
}

export function getCadmicroGcsConfig(): CadmicroGcsConfig | null {
  const bucket = process.env.GCS_BUCKET_NAME
  const clientEmail = process.env.GCS_CLIENT_EMAIL
  const privateKey = process.env.GCS_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!bucket || !clientEmail || !privateKey) return null
  return { bucket, clientEmail, privateKey }
}

/**
 * Assinador de leitura de 15 minutos para o bucket configurado. Devolve `null`
 * para o objeto cuja assinatura falhar, sem lançar e sem registrar o motivo.
 */
export function createCadmicroReadSigner(
  config: CadmicroGcsConfig
): CadmicroReadSigner {
  const storage = new Storage({
    credentials: {
      client_email: config.clientEmail,
      private_key: config.privateKey,
    },
  })
  const bucket = storage.bucket(config.bucket)

  return async objectPath => {
    try {
      const [signedUrl] = await bucket.file(objectPath).getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + CADMICRO_SIGNED_URL_TTL_MS,
      })
      return signedUrl || null
    } catch {
      return null
    }
  }
}

/** Contexto de assinatura da requisição: vazio quando não há credenciais. */
export function getCadmicroSigningContext(): CadmicroFileSigningContext {
  const config = getCadmicroGcsConfig()
  if (!config) return { bucket: null, sign: null }
  try {
    return { bucket: config.bucket, sign: createCadmicroReadSigner(config) }
  } catch {
    // Chave privada malformada: mesmo efeito de não ter credenciais
    return { bucket: null, sign: null }
  }
}
