import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AVISO_POUCO_CONFIAVEL,
  textoDoAlertaDaSerie,
  varianteDoAlerta,
} from '@/lib/cadmicro-format'
import type { CadmicroAlertaSerie } from '@/types/cadmicro'
import { AlertTriangle, Info, ShieldAlert } from 'lucide-react'

/**
 * Banner de alerta de nº de série duplicado, no topo da busca por série. É um
 * indício a conferir, nunca uma prova de furto: o texto diz isso.
 */
export function AlertaSerie({
  alert,
  temHistorico,
}: {
  alert: CadmicroAlertaSerie
  temHistorico: boolean
}) {
  const texto = textoDoAlertaDaSerie(alert, temHistorico)
  const variante = varianteDoAlerta(alert.level)

  return (
    <div className="space-y-3">
      {texto && (
        <Alert variant={variante}>
          {alert.level === 'high' ? (
            <ShieldAlert aria-hidden />
          ) : alert.level === 'medium' ? (
            <AlertTriangle aria-hidden />
          ) : (
            <Info aria-hidden />
          )}
          <AlertTitle>{texto.title}</AlertTitle>
          <AlertDescription>
            <p>{texto.description}</p>
          </AlertDescription>
        </Alert>
      )}
      {alert.lowConfidence && (
        <Alert variant="warning">
          <AlertTriangle aria-hidden />
          <AlertTitle>Nº de série pouco confiável</AlertTitle>
          <AlertDescription>
            <p>{AVISO_POUCO_CONFIAVEL}</p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
