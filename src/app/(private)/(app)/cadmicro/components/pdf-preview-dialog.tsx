'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ExternalLink, Loader2, X } from 'lucide-react'
import dynamic from 'next/dynamic'

// O pdfjs-dist acessa `DOMMatrix` ao ser importado e quebra o SSR de qualquer
// página que importe este dialog: o visualizador só carrega no navegador
const PdfDocumentViewer = dynamic(
  () => import('./pdf-document-viewer').then(mod => mod.PdfDocumentViewer),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"
        role="status"
      >
        <Loader2 className="size-5 animate-spin" aria-hidden />
        Carregando PDF...
      </div>
    ),
  }
)

interface PdfPreviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** URL assinada emitida pelo BFF (nunca a URL crua do GCS). */
  signedUrl: string
  /** Título do dialog: o que é o arquivo e de qual equipamento. */
  title: string
  onExpirado?: () => void
}

/**
 * PDF dentro do portal. Tela cheia no celular; de `sm` para cima, um dialog
 * de largura média. O botão "Abrir em nova aba" é a saída se o visualizador
 * não der conta (PDF grande ou corrompido).
 */
export function PdfPreviewDialog({
  open,
  onOpenChange,
  signedUrl,
  title,
  onExpirado,
}: PdfPreviewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh max-h-dvh w-dvw max-w-none flex-col gap-3 overflow-hidden rounded-none p-4 sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg"
        onOpenAutoFocus={event => event.preventDefault()}
      >
        {/* Fechar com área de toque de 44 px (o botão padrão do Dialog tem 16 px) */}
        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-2 right-2 size-11"
            aria-label="Fechar"
          >
            <X className="size-5" aria-hidden />
          </Button>
        </DialogClose>
        <DialogHeader className="min-w-0 pr-12 text-left">
          <DialogTitle className="min-w-0 break-words text-base font-medium">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Visualização do PDF dentro do portal.
          </DialogDescription>
        </DialogHeader>

        {/* Só monta o visualizador com o dialog aberto: fechar descarta o PDF */}
        {open && (
          <PdfDocumentViewer signedUrl={signedUrl} onExpirado={onExpirado} />
        )}

        <Button
          asChild
          variant="outline"
          className="h-11 w-full sm:w-auto sm:self-end"
        >
          <a href={signedUrl} target="_blank" rel="noopener noreferrer">
            Abrir em nova aba
            <ExternalLink className="size-4" aria-hidden />
          </a>
        </Button>
      </DialogContent>
    </Dialog>
  )
}
