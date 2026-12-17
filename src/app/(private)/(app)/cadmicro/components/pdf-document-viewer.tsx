'use client'

import { Button } from '@/components/ui/button'
import { MENSAGEM_SEM_CONEXAO } from '@/lib/cadmicro-format'
import { ChevronLeft, ChevronRight, ExternalLink, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'

// O worker vem de /public (copiado do pdfjs-dist por scripts/copy-pdfjs-worker.mjs
// no predev/prebuild), para o bundler não empacotá-lo
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'

// Objeto estável: um novo a cada render faria o react-pdf recarregar o PDF.
// `isEvalSupported: false` impede o pdf.js de usar `new Function`, que a CSP
// (sem `unsafe-eval`) bloquearia com uma violação no console
const DOCUMENT_OPTIONS = { isEvalSupported: false } as const

const MAX_PAGE_WIDTH = 720

interface PdfDocumentViewerProps {
  /** URL assinada que o BFF emitiu. Os bytes vêm do proxy do BFF, não do GCS. */
  signedUrl: string
  /** O link venceu (410 do proxy): a tela renova as URLs assinadas. */
  onExpirado?: () => void
}

type Estado =
  | { status: 'carregando' }
  | { status: 'pronto'; blob: Blob }
  | { status: 'erro'; message: string }

const MENSAGENS: Record<number, string> = {
  410: 'O link do arquivo expirou. Feche e abra de novo para renovar.',
  413: 'O arquivo é grande demais para visualizar aqui.',
  415: 'O arquivo não é um PDF válido.',
  503: 'Visualização de arquivos indisponível no momento.',
}
const MENSAGEM_PADRAO = 'Não foi possível carregar o PDF.'

/**
 * Visualizador de PDF dentro do portal (react-pdf). O pdf.js baixa o arquivo
 * por `fetch`, e o bucket não libera CORS para o portal: por isso os bytes vêm
 * do proxy do BFF (`POST /api/cadmicro/arquivos`), que baixa a URL assinada no
 * servidor. Só carrega no navegador (`dynamic` com `ssr: false` no dialog): o
 * pdfjs-dist usa `DOMMatrix` ao ser importado e quebraria o SSR.
 */
export function PdfDocumentViewer({
  signedUrl,
  onExpirado,
}: PdfDocumentViewerProps) {
  const [estado, setEstado] = useState<Estado>({ status: 'carregando' })
  const [numPages, setNumPages] = useState(0)
  const [pagina, setPagina] = useState(1)
  const [largura, setLargura] = useState(0)
  const container = useRef<HTMLDivElement>(null)
  const onExpiradoRef = useRef(onExpirado)
  onExpiradoRef.current = onExpirado

  useEffect(() => {
    const controller = new AbortController()
    setEstado({ status: 'carregando' })
    setNumPages(0)
    setPagina(1)

    async function baixar() {
      try {
        const response = await fetch('/api/cadmicro/arquivos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: signedUrl }),
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) {
          if (response.status === 410) onExpiradoRef.current?.()
          setEstado({
            status: 'erro',
            message: MENSAGENS[response.status] ?? MENSAGEM_PADRAO,
          })
          return
        }
        // Blob, e não Uint8Array: o pdf.js transfere (esvazia) o ArrayBuffer que
        // recebe, e o React pode montar o componente duas vezes com o mesmo dado
        const blob = new Blob([await response.arrayBuffer()], {
          type: 'application/pdf',
        })
        setEstado({ status: 'pronto', blob })
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setEstado({ status: 'erro', message: MENSAGEM_SEM_CONEXAO })
      }
    }

    void baixar()
    return () => controller.abort()
  }, [signedUrl])

  // A página acompanha a largura do espaço disponível (celular ou desktop)
  useEffect(() => {
    const element = container.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setLargura(Math.floor(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const falhou = useCallback(
    () =>
      setEstado({
        status: 'erro',
        message: MENSAGEM_PADRAO,
      }),
    []
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        ref={container}
        className="min-h-0 flex-1 overflow-auto rounded-md bg-muted/40 p-2"
      >
        {estado.status === 'carregando' && (
          <div
            className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"
            role="status"
          >
            <Loader2 className="size-5 animate-spin" aria-hidden />
            Carregando PDF...
          </div>
        )}

        {estado.status === 'erro' && (
          <div className="space-y-3 p-6 text-center" role="alert">
            <p className="text-sm text-muted-foreground">{estado.message}</p>
            <Button asChild variant="outline" className="h-11">
              <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                Abrir em nova aba
                <ExternalLink className="size-4" aria-hidden />
              </a>
            </Button>
          </div>
        )}

        {estado.status === 'pronto' && largura > 0 && (
          <Document
            file={estado.blob}
            options={DOCUMENT_OPTIONS}
            loading={
              <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
                <Loader2 className="size-5 animate-spin" aria-hidden />
                Carregando PDF...
              </div>
            }
            error={null}
            noData={null}
            onLoadSuccess={({ numPages: total }) => {
              setNumPages(total)
              setPagina(1)
            }}
            onLoadError={falhou}
            className="flex flex-col items-center"
          >
            <Page
              pageNumber={pagina}
              width={Math.min(largura - 16, MAX_PAGE_WIDTH)}
              // Sem camada de texto e de anotações: é só para ler o documento, e
              // os links de dentro do PDF não devem ser clicáveis aqui
              renderTextLayer={false}
              renderAnnotationLayer={false}
              loading={
                <div className="flex items-center justify-center p-10">
                  <Loader2
                    className="size-5 animate-spin text-muted-foreground"
                    aria-hidden
                  />
                </div>
              }
            />
          </Document>
        )}
      </div>

      {estado.status === 'pronto' && numPages > 0 && (
        <nav
          className="flex items-center justify-between gap-2"
          aria-label="Páginas do PDF"
        >
          <Button
            type="button"
            variant="outline"
            className="h-11 min-w-28"
            disabled={pagina <= 1}
            onClick={() => setPagina(atual => Math.max(1, atual - 1))}
          >
            <ChevronLeft className="size-4" aria-hidden />
            Anterior
          </Button>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {pagina} de {numPages}
          </span>
          <Button
            type="button"
            variant="outline"
            className="h-11 min-w-28"
            disabled={pagina >= numPages}
            onClick={() => setPagina(atual => Math.min(numPages, atual + 1))}
          >
            Próxima
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}
    </div>
  )
}
