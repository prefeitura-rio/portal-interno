import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// CadMicro: o que roda no navegador nunca importa o que é do servidor (client
// Orval com cookies, assinatura do GCS, erros do BFF) e nunca registra dado
// pessoal. A tela também segue as decisões do plano: busca exata por botão ou
// Enter, sem debounce, e sem CSS inline.

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const UI_DIR = join(SRC, 'app/(private)/(app)/cadmicro')

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

const uiFiles = filesUnder(UI_DIR).filter(path => /\.tsx?$/.test(path))
const hookFile = join(SRC, 'hooks/use-cadmicro.ts')
const source = (path: string) => readFileSync(path, 'utf8')
const withoutComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const clientFiles = [
  ...uiFiles.filter(path => /^\s*['"]use client['"]/.test(source(path))),
  hookFile,
]

const SERVER_ONLY_IMPORTS = [
  /@\/http-rmi/,
  /http-rmi\//,
  /custom-fetch-rmi/,
  /@\/lib\/cadmicro-gcs/,
  /@\/lib\/cadmicro-bff/,
  /@google-cloud\/storage/,
  /['"]next\/server['"]/,
  /['"]next\/headers['"]/,
  /@\/lib\/feature-flags/,
]

describe('CadMicro: fronteira entre navegador e servidor', () => {
  test('encontra os arquivos da tela', () => {
    assert.ok(uiFiles.length >= 8, `achei ${uiFiles.length} arquivos de UI`)
    assert.ok(clientFiles.length >= 8)
  })

  test('nenhum arquivo client importa módulo de servidor', () => {
    for (const path of clientFiles) {
      for (const pattern of SERVER_ONLY_IMPORTS) {
        assert.doesNotMatch(source(path), pattern, `${path} importa ${pattern}`)
      }
    }
  })

  test('nenhum arquivo da tela ou do hook escreve em console', () => {
    for (const path of [...uiFiles, hookFile]) {
      assert.doesNotMatch(source(path), /console\./, path)
    }
  })

  test('a URL crua do GCS não aparece na tela', () => {
    for (const path of [...uiFiles, hookFile]) {
      assert.doesNotMatch(source(path), /storage\.googleapis\.com/, path)
      assert.doesNotMatch(source(path), /_photo_url/, path)
    }
  })

  test('sem CSS inline nem cores fixas na tela', () => {
    for (const path of uiFiles) {
      const code = source(path)
      assert.doesNotMatch(code, /style=\{\{/, `${path}: style inline`)
      assert.doesNotMatch(
        code,
        /#[0-9a-fA-F]{3,8}\b/,
        `${path}: cor hexadecimal`
      )
      assert.doesNotMatch(code, /\bbg-\[|\btext-\[#|\bborder-\[#/, path)
    }
  })

  test('o layout é de servidor, dinâmico, e respeita a flag e os papéis', () => {
    const layout = source(join(UI_DIR, 'layout.tsx'))
    assert.doesNotMatch(layout, /^\s*['"]use client['"]/)
    assert.match(layout, /export const dynamic = 'force-dynamic'/)
    assert.match(layout, /isCadmicroEnabled\(\)/)
    assert.match(layout, /notFound\(\)/)
    assert.match(layout, /requiredRoles=\{\[\.\.\.CADMICRO_ROLES\]\}/)
  })

  test('a consulta nunca é parcial nem automática: sem debounce nem timer', () => {
    const consulta = source(join(UI_DIR, 'components/consulta-cadmicro.tsx'))
    assert.doesNotMatch(
      withoutComments(consulta),
      /debounce|setTimeout|setInterval|useDeferredValue/i
    )
    assert.match(consulta, /onSubmit=\{pesquisarCpf\}/)
    assert.match(consulta, /onSubmit=\{pesquisarSerie\}/)
    assert.match(consulta, /type="submit"/)
  })

  test('os campos são próprios para o celular', () => {
    const consulta = source(join(UI_DIR, 'components/consulta-cadmicro.tsx'))
    for (const attr of [
      'inputMode="numeric"',
      'autoCapitalize="characters"',
      'autoCorrect="off"',
      'spellCheck={false}',
      'enterKeyHint="search"',
      'autoComplete="off"',
      'placeholder="Pesquisar por CPF"',
      'placeholder="Pesquisar por nº de série"',
    ]) {
      assert.ok(consulta.includes(attr), `falta ${attr}`)
    }
    // Abas com 44 px: a lista precisa de 6 px a mais (3 px de folga em cada lado)
    assert.match(consulta, /<TabsList className="grid h-13 /)
    assert.equal(
      consulta.match(/<TabsTrigger [^>]*className="h-11 /g)?.length,
      2
    )
    // Campos e botões com 44 px de altura (h-11) ou mais
    assert.equal(
      consulta.match(/className="h-11 sm:max-w-xs sm:flex-1"/g)?.length,
      2
    )
    assert.ok((consulta.match(/h-11 w-full/g)?.length ?? 0) >= 2)
  })

  test('as miniaturas carregam sob demanda, sem repassar o referrer', () => {
    const preview = source(join(UI_DIR, 'components/arquivo-preview.tsx'))
    assert.match(preview, /loading="lazy"/)
    assert.match(preview, /referrerPolicy="no-referrer"/)
    assert.match(preview, /rel="noopener noreferrer"|PdfPreviewDialog/)
  })

  test('imagem abre no visualizador do portal (react-photo-view), com um PhotoProvider por equipamento', () => {
    const preview = source(join(UI_DIR, 'components/arquivo-preview.tsx'))
    const card = source(join(UI_DIR, 'components/equipamento-card.tsx'))
    assert.match(preview, /from 'react-photo-view'/)
    assert.match(preview, /<PhotoView src=\{arquivo\.signedUrl\}>/)
    assert.match(card, /<PhotoProvider>/)
    // o Dialog de imagem feito à mão saiu
    assert.doesNotMatch(preview, /DialogContent|<Dialog\b/)
  })

  test('nenhum arquivo da tela usa quadro embutido do GCS (a CSP não libera) nem o PDF cru', () => {
    for (const path of uiFiles) {
      assert.doesNotMatch(source(path), /<iframe|<object|<embed/, path)
    }
  })

  test('o PDF só chega ao navegador pelo proxy do BFF, e o pdf.js só roda no navegador', () => {
    const viewer = source(join(UI_DIR, 'components/pdf-document-viewer.tsx'))
    const dialog = source(join(UI_DIR, 'components/pdf-preview-dialog.tsx'))
    // bytes do proxy (POST, URL no corpo), nunca fetch direto da URL do GCS
    assert.match(viewer, /fetch\('\/api\/cadmicro\/arquivos'/)
    assert.match(viewer, /method: 'POST'/)
    assert.doesNotMatch(viewer, /fetch\(signedUrl|fetch\(arquivo/)
    // worker local e sem `new Function` (a CSP não tem unsafe-eval)
    assert.match(viewer, /workerSrc = '\/pdf\.worker\.min\.mjs'/)
    assert.match(viewer, /isEvalSupported: false/)
    // o fechar do dialog tem área de toque de 44 px (o padrão do Dialog tem 16 px)
    assert.match(dialog, /showCloseButton=\{false\}/)
    assert.match(dialog, /size-11/)
    // links de dentro do PDF não ficam clicáveis
    assert.match(viewer, /renderAnnotationLayer=\{false\}/)
    // o visualizador entra por dynamic com ssr: false; nada o importa de forma estática
    assert.match(dialog, /ssr: false/)
    for (const path of uiFiles) {
      if (path.endsWith('pdf-document-viewer.tsx')) continue
      assert.doesNotMatch(
        withoutComments(source(path)),
        /from '\.\/pdf-document-viewer'|from 'react-pdf'/,
        path
      )
    }
  })

  test('no celular os arquivos empilham; de sm para cima ficam em 3 colunas', () => {
    const card = source(join(UI_DIR, 'components/equipamento-card.tsx'))
    assert.match(card, /grid grid-cols-1 gap-3 sm:grid-cols-3/)
    assert.doesNotMatch(card, /grid grid-cols-3 gap-3/)
    const preview = source(join(UI_DIR, 'components/arquivo-preview.tsx'))
    // a linha toda é o alvo de toque (64 px de miniatura)
    assert.match(preview, /min-h-16/)
    assert.match(preview, /size-16/)
  })

  test('o detalhe lê o CPF com use(params) (params é assíncrono)', () => {
    const detalhe = source(join(UI_DIR, '[cpf]/page.tsx'))
    assert.match(detalhe, /params: Promise<\{ cpf: string \}>/)
    assert.match(detalhe, /use\(params\)/)
  })
})
