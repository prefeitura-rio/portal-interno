import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { registerSrcLoader } from './support/register-src-loader.ts'

// CadMicro: o pdfjs-dist (via react-pdf) acessa `DOMMatrix` ao ser importado.
// Importado de forma estática, quebraria o SSR da tela de detalhe (HTTP 500).
// O Node de teste, como o servidor do Next, não tem `DOMMatrix`.

registerSrcLoader()

const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { EquipamentoCard } = await import(
  '../../app/(private)/(app)/cadmicro/components/equipamento-card.tsx'
)
const { PdfPreviewDialog } = await import(
  '../../app/(private)/(app)/cadmicro/components/pdf-preview-dialog.tsx'
)

const SIGNED = 'https://assinada.test/arquivo?X-Goog-Signature=assinatura'

function vehicle(files: Record<string, unknown>) {
  return {
    id: 'v1',
    role: 'owner',
    displayName: 'Minha moto',
    vehicleType: 'ciclomotor',
    brandName: 'Honda',
    modelName: 'Biz 125',
    color: 'Vermelho',
    serialNumber: '9C2JC30',
    registrationNumber: 'RJ-E-000001',
    hasInvoice: true,
    createdAt: '2026-03-01T12:00:00Z',
    owner: null,
    conductors: [],
    serialAlert: { level: 'none', activeRecords: 1 },
    files,
  }
}

const render = (files: Record<string, unknown>) =>
  renderToString(
    createElement(EquipamentoCard, {
      vehicle: vehicle(files),
      destacado: false,
      onErroDeCarga: () => {},
    } as never)
  )

describe('CadMicro: SSR sem pdf.js', () => {
  test('o ambiente de teste não tem DOMMatrix, como o servidor do Next', () => {
    assert.equal(
      typeof (globalThis as { DOMMatrix?: unknown }).DOMMatrix,
      'undefined'
    )
  })

  test('o detalhe com PDF e imagens renderiza no servidor', () => {
    const html = render({
      serial: {
        status: 'disponivel',
        signedUrl: `${SIGNED}1`,
        fileName: 'serie.png',
        isPdf: false,
      },
      invoice: {
        status: 'disponivel',
        signedUrl: `${SIGNED}2`,
        fileName: 'nota-fiscal.pdf',
        isPdf: true,
      },
      vehicle: {
        status: 'disponivel',
        signedUrl: `${SIGNED}3`,
        fileName: 'moto.jpg',
        isPdf: false,
      },
    })
    assert.match(html, /Arquivos enviados/)
    assert.match(html, /Abrir PDF: Nota fiscal/)
    assert.match(html, /Ampliar: Número de série/)
    assert.match(html, /Ampliar: Foto do equipamento/)
  })

  test('o dialog de PDF fechado renderiza no servidor e não monta o visualizador', () => {
    const html = renderToString(
      createElement(PdfPreviewDialog, {
        open: false,
        onOpenChange: () => {},
        signedUrl: SIGNED,
        title: 'Nota fiscal',
      })
    )
    assert.doesNotMatch(html, /Carregando PDF/)
    assert.doesNotMatch(html, /Abrir em nova aba/)
  })
})

describe('CadMicro: arquivos no celular', () => {
  test('a lista empilha (uma coluna) e vira 3 colunas de sm em diante', () => {
    const html = render({
      serial: { status: 'ausente' },
      invoice: { status: 'ausente' },
      vehicle: { status: 'ausente' },
    })
    assert.match(html, /grid grid-cols-1 gap-3 sm:grid-cols-3/)
  })

  test('cada arquivo mostra o rótulo e o estado ao lado da miniatura', () => {
    const html = render({
      serial: { status: 'indisponivel' },
      invoice: { status: 'ausente' },
      vehicle: {
        status: 'disponivel',
        signedUrl: SIGNED,
        fileName: 'moto.jpg',
        isPdf: false,
      },
    })
    assert.match(html, /Número de série/)
    assert.match(html, /Indisponível/)
    assert.match(html, /Sem nota fiscal/)
    assert.match(html, /Imagem · toque para ampliar/)
  })

  test('PDF mostra o nome e que abre ao toque; imagem nunca usa a URL crua do GCS', () => {
    const html = render({
      serial: { status: 'ausente' },
      invoice: {
        status: 'disponivel',
        signedUrl: SIGNED,
        fileName: 'nota-fiscal.pdf',
        isPdf: true,
      },
      vehicle: { status: 'ausente' },
    })
    assert.match(html, /PDF · nota-fiscal\.pdf · toque para abrir/)
    assert.doesNotMatch(html, /storage\.googleapis\.com/)
  })

  test('alvo de toque de 64 px (a linha toda) e miniatura de 64 px no celular', () => {
    const html = render({
      serial: {
        status: 'disponivel',
        signedUrl: SIGNED,
        fileName: 's.png',
        isPdf: false,
      },
      invoice: { status: 'ausente' },
      vehicle: { status: 'ausente' },
    })
    assert.match(html, /min-h-16/)
    assert.match(html, /size-16/)
  })

  test('imagem com lazy loading e sem referrer', () => {
    const html = render({
      serial: {
        status: 'disponivel',
        signedUrl: SIGNED,
        fileName: 's.png',
        isPdf: false,
      },
      invoice: { status: 'ausente' },
      vehicle: { status: 'ausente' },
    })
    assert.match(html, /loading="lazy"/)
    assert.match(
      html,
      /referrerPolicy="no-referrer"|referrerpolicy="no-referrer"/
    )
  })
})
