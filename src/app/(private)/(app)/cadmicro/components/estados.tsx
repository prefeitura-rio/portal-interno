import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AlertCircle, RotateCw, SearchX } from 'lucide-react'

export function ConsultaSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

/** Falha da consulta, com "Tentar de novo" quando valer a pena repetir. */
export function ErroDaConsulta({
  message,
  onTentarDeNovo,
}: {
  message: string
  onTentarDeNovo?: () => void
}) {
  return (
    <div className="space-y-3">
      <Alert variant="destructive">
        <AlertCircle aria-hidden />
        <AlertTitle>Não foi possível concluir a consulta</AlertTitle>
        <AlertDescription>
          <p>{message}</p>
        </AlertDescription>
      </Alert>
      {onTentarDeNovo && (
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full sm:w-auto"
          onClick={onTentarDeNovo}
        >
          <RotateCw className="size-4" aria-hidden />
          Tentar de novo
        </Button>
      )}
    </div>
  )
}

export function SemResultado({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-muted-foreground">
      <SearchX className="size-6" aria-hidden />
      <p className="text-sm">{children}</p>
    </div>
  )
}
