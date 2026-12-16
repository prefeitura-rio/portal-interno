'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import type { CadmicroArquivo } from '@/types/cadmicro'
import { ExternalLink, FileText, ImageOff, X } from 'lucide-react'
import { useState } from 'react'

interface ArquivoPreviewProps {
  arquivo: CadmicroArquivo
  /** Rótulo do arquivo: "Número de série", "Nota fiscal" ou "Foto do equipamento". */
  rotulo: string
  /** Texto alternativo da imagem, com o equipamento. */
  alt: string
  /** O que mostrar quando o arquivo não foi enviado. */
  textoAusente: string
  /**
   * Chamado quando a imagem não carrega (em geral, assinatura vencida com a
   * página aberta): a tela refaz a consulta para renovar as URLs assinadas.
   */
  onErroDeCarga?: () => void
}

/**
 * Miniatura quadrada de um arquivo do equipamento. A imagem abre em tela cheia
 * ao toque; o PDF vira um ícone com link para abrir em nova aba (a CSP não
 * libera quadro do GCS, então não dá para embutir). Sem imagem nem quebra de
 * página: "indisponível" ou o texto de ausente.
 */
export function ArquivoPreview({
  arquivo,
  rotulo,
  alt,
  textoAusente,
  onErroDeCarga,
}: ArquivoPreviewProps) {
  // A URL que falhou: uma URL nova (depois da renovação) tem outra chance
  const [urlComErro, setUrlComErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState(false)

  return (
    <figure className="min-w-0 space-y-1.5">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {rotulo}
      </figcaption>
      {corpo()}
    </figure>
  )

  function corpo() {
    if (arquivo.status === 'ausente') {
      return (
        <Placeholder icon={<FileText className="size-5" aria-hidden />}>
          {textoAusente}
        </Placeholder>
      )
    }

    if (arquivo.status === 'indisponivel') {
      return (
        <Placeholder icon={<ImageOff className="size-5" aria-hidden />}>
          Indisponível
        </Placeholder>
      )
    }

    if (arquivo.isPdf) {
      return (
        <div className="flex aspect-square min-h-11 flex-col items-center justify-center gap-1 rounded-md border bg-muted/40 p-2 text-center">
          <FileText
            className="size-6 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="line-clamp-2 w-full break-all text-xs">
            {arquivo.fileName}
          </span>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-11 w-full text-xs"
          >
            <a
              href={arquivo.signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir PDF: ${rotulo}`}
            >
              Abrir
              <ExternalLink className="size-3" aria-hidden />
            </a>
          </Button>
        </div>
      )
    }

    if (urlComErro === arquivo.signedUrl) {
      return (
        <Placeholder icon={<ImageOff className="size-5" aria-hidden />}>
          Imagem indisponível
        </Placeholder>
      )
    }

    return (
      <>
        <button
          type="button"
          onClick={() => setAberto(true)}
          className="block aspect-square min-h-11 w-full overflow-hidden rounded-md border bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          aria-label={`Ampliar: ${rotulo}`}
        >
          <img
            src={arquivo.signedUrl}
            alt={alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="size-full object-cover"
            onError={() => {
              setUrlComErro(arquivo.signedUrl)
              onErroDeCarga?.()
            }}
          />
        </button>

        <Dialog open={aberto} onOpenChange={setAberto}>
          <DialogContent
            showCloseButton={false}
            className="h-dvh w-dvw max-w-none gap-0 rounded-none border-0 bg-black/95 p-0 text-white sm:max-w-none"
          >
            <DialogTitle className="sr-only">{rotulo}</DialogTitle>
            <DialogDescription className="sr-only">{alt}</DialogDescription>
            <DialogClose asChild>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute top-3 right-3 z-10 size-11"
                aria-label="Fechar"
              >
                <X className="size-5" aria-hidden />
              </Button>
            </DialogClose>
            <div className="flex size-full items-center justify-center overflow-auto p-2 pt-14 pb-16 touch-pinch-zoom">
              <img
                src={arquivo.signedUrl}
                alt={alt}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
                onError={() => {
                  setUrlComErro(arquivo.signedUrl)
                  setAberto(false)
                  onErroDeCarga?.()
                }}
              />
            </div>
            <div className="absolute inset-x-0 bottom-0 flex justify-center p-3">
              <Button asChild variant="secondary" className="h-11">
                <a
                  href={arquivo.signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir em nova aba
                  <ExternalLink className="size-4" aria-hidden />
                </a>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    )
  }
}

function Placeholder({
  icon,
  children,
}: {
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex aspect-square min-h-11 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/30 p-2 text-center text-xs text-muted-foreground">
      {icon}
      <span>{children}</span>
    </div>
  )
}
