'use client'

import { cn } from '@/lib/utils'
import type { CadmicroArquivo } from '@/types/cadmicro'
import { FileText, ImageOff } from 'lucide-react'
import { useState } from 'react'
import { PhotoView } from 'react-photo-view'
import 'react-photo-view/dist/react-photo-view.css'
import { PdfPreviewDialog } from './pdf-preview-dialog'

interface ArquivoPreviewProps {
  arquivo: CadmicroArquivo
  /** Rótulo do arquivo: "Número de série", "Nota fiscal" ou "Foto do equipamento". */
  rotulo: string
  /** Texto alternativo da imagem, com o equipamento. */
  alt: string
  /** O que mostrar quando o arquivo não foi enviado. */
  textoAusente: string
  /**
   * Chamado quando o arquivo não abre (em geral, assinatura vencida com a
   * página aberta): a tela refaz a consulta para renovar as URLs assinadas.
   */
  onErroDeCarga?: () => void
}

// No celular (abaixo de `sm`) o arquivo é uma linha: miniatura de 64 px e o
// texto ao lado, e a linha toda é o alvo de toque. De `sm` para cima volta a
// ser a miniatura quadrada, com o rótulo em cima.
const LINHA =
  'flex min-h-16 w-full items-center gap-3 rounded-md border p-2 text-left sm:min-h-0 sm:flex-col sm:items-stretch sm:gap-1.5 sm:border-0 sm:p-0'
const MINIATURA =
  'size-16 shrink-0 overflow-hidden rounded-md border bg-muted/40 sm:aspect-square sm:size-auto sm:w-full'

/**
 * Um arquivo enviado do equipamento. Imagem abre no visualizador do portal
 * (`react-photo-view`, com zoom por pinça e passar entre as imagens do mesmo
 * equipamento: precisa estar dentro de um `PhotoProvider`). PDF abre num
 * dialog com o `react-pdf`. Sem imagem nem quebra de página: "indisponível" ou
 * o texto de ausente.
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
  const [pdfAberto, setPdfAberto] = useState(false)

  if (arquivo.status === 'ausente') {
    return (
      <Estatico
        rotulo={rotulo}
        detalhe={textoAusente}
        icone={<FileText className="size-5" aria-hidden />}
      />
    )
  }

  if (arquivo.status === 'indisponivel') {
    return (
      <Estatico
        rotulo={rotulo}
        detalhe="Indisponível"
        icone={<ImageOff className="size-5" aria-hidden />}
      />
    )
  }

  if (arquivo.isPdf) {
    return (
      <>
        <button
          type="button"
          onClick={() => setPdfAberto(true)}
          className={cn(LINHA, FOCO)}
          aria-label={`Abrir PDF: ${rotulo}`}
        >
          <div
            className={cn(
              MINIATURA,
              'flex flex-col items-center justify-center gap-1 p-1'
            )}
          >
            <FileText
              className="size-6 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <span className="hidden w-full break-all text-center text-xs sm:line-clamp-2">
              {arquivo.fileName}
            </span>
          </div>
          <Texto
            rotulo={rotulo}
            detalhe={`PDF · ${arquivo.fileName} · toque para abrir`}
          />
        </button>
        <PdfPreviewDialog
          open={pdfAberto}
          onOpenChange={setPdfAberto}
          signedUrl={arquivo.signedUrl}
          title={`${rotulo}: ${alt}`}
          onExpirado={onErroDeCarga}
        />
      </>
    )
  }

  if (urlComErro === arquivo.signedUrl) {
    return (
      <Estatico
        rotulo={rotulo}
        detalhe="Imagem indisponível"
        icone={<ImageOff className="size-5" aria-hidden />}
      />
    )
  }

  return (
    <PhotoView src={arquivo.signedUrl}>
      <button
        type="button"
        className={cn(LINHA, FOCO)}
        aria-label={`Ampliar: ${rotulo}`}
      >
        <div className={MINIATURA}>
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
        </div>
        <Texto rotulo={rotulo} detalhe="Imagem · toque para ampliar" />
      </button>
    </PhotoView>
  )
}

const FOCO =
  'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'

/**
 * Rótulo e detalhe. No celular os dois ficam ao lado da miniatura; de `sm`
 * para cima o rótulo sobe para cima dela e o detalhe some (a miniatura basta).
 */
function Texto({ rotulo, detalhe }: { rotulo: string; detalhe: string }) {
  return (
    <div className="min-w-0 flex-1 space-y-0.5 sm:order-first sm:flex-none">
      <p className="text-xs font-medium text-muted-foreground">{rotulo}</p>
      <p className="break-words text-sm sm:hidden">{detalhe}</p>
    </div>
  )
}

/** Arquivo sem o que abrir: o texto vai ao lado (celular) ou dentro do quadro. */
function Estatico({
  rotulo,
  detalhe,
  icone,
}: {
  rotulo: string
  detalhe: string
  icone: React.ReactNode
}) {
  return (
    <div className={cn(LINHA, 'sm:border-0')}>
      <div
        className={cn(
          MINIATURA,
          'flex flex-col items-center justify-center gap-1 border-dashed bg-muted/30 p-1 text-center text-xs text-muted-foreground'
        )}
      >
        {icone}
        <span className="hidden sm:inline">{detalhe}</span>
      </div>
      <Texto rotulo={rotulo} detalhe={detalhe} />
    </div>
  )
}
