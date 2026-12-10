import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { beforeEach, describe, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// DEV-1105: a Go API responde `{ "error": "..." }` quando recusa a importação
// de inscrições (arquivo inválido, grande demais, curso de outra secretaria,
// curso inexistente), mas o BFF lia só `message`, e o toast mostrava o texto
// genérico "Erro 400 ao importar inscrições". Aqui o handler real é chamado
// com o cliente Orval da API de inscrições substituído por um stub que devolve
// os corpos de erro no formato real da API (cursos e arquivos sintéticos).

const SRC_ROOT = new URL('../../../../', import.meta.url)

type ApiResponse = { status: number; data: unknown }
type TestGlobals = typeof globalThis & {
  __dev1105Response?: ApiResponse
  __dev1105Throws?: boolean
  __dev1105Calls?: { courseId: number }[]
}
const testGlobals = globalThis as TestGlobals

function moduleUrl(source: string): string {
  return `data:text/javascript,${encodeURIComponent(source)}`
}

const STUBS: Record<string, string> = {
  '@/http-gorio/inscricoes/inscricoes': moduleUrl(`
    export async function postApiV1CoursesCourseIdEnrollmentsImport(courseId) {
      globalThis.__dev1105Calls.push({ courseId })
      if (globalThis.__dev1105Throws) throw new Error('rede indisponível')
      return globalThis.__dev1105Response
    }
  `),
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = STUBS[specifier]
    if (stub) {
      return { url: stub, shortCircuit: true }
    }
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context)
    }
    if (specifier.startsWith('@/')) {
      const target = new URL(`${specifier.slice(2)}.ts`, SRC_ROOT)
      return nextResolve(target.href, context)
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

const { NextRequest } = await import('next/server')
const route = await import('../[course-id]/import/route.ts')

const COURSE_ID = '123'
const params = () => Promise.resolve({ 'course-id': COURSE_ID })

function importRequest(): InstanceType<typeof NextRequest> {
  const formData = new FormData()
  formData.append(
    'file',
    new File(['cpf,nome\n'], 'inscricoes-sinteticas.csv', { type: 'text/csv' })
  )
  return new NextRequest(
    `http://localhost/api/enrollments/${COURSE_ID}/import`,
    { method: 'POST', body: formData }
  )
}

/** Chama o handler com a Go API respondendo `status` e `data`. */
async function importWith(status: number, data: unknown) {
  testGlobals.__dev1105Response = { status, data }
  const response = await route.POST(importRequest(), { params: params() })
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  }
}

const HTML_FORBIDDEN =
  '<html><head><title>403</title></head><body>403 Forbidden</body></html>'
const HTML_EXT_AUTHZ =
  '<html><body><h1>Acesso negado</h1><p>denied by ext_authz: JWT validation failed</p></body></html>'

beforeEach(() => {
  testGlobals.__dev1105Response = undefined
  testGlobals.__dev1105Throws = false
  testGlobals.__dev1105Calls = []
  // O handler registra o corpo recusado pela API; fora do teste, só ruído
  mock.method(console, 'error', () => {})
})

describe('POST /api/enrollments/[course-id]/import: recusa da Go API em { error }', () => {
  const recusas: { name: string; status: number; error: string }[] = [
    {
      name: '400 de formato de arquivo',
      status: 400,
      error: 'Formato de arquivo inválido. Aceito: CSV ou XLSX',
    },
    {
      name: '400 de arquivo grande',
      status: 400,
      error: 'Arquivo muito grande. Tamanho máximo: 10MB',
    },
    {
      name: '403 de curso de outra secretaria',
      status: 403,
      error: 'Acesso negado: curso não pertence à sua secretaria',
    },
    {
      name: '404 de curso inexistente',
      status: 404,
      error: 'Curso não encontrado',
    },
    { name: '500 da API', status: 500, error: 'Erro ao processar importação' },
  ]

  for (const { name, status, error } of recusas) {
    test(`repassa a mensagem do ${name} e mantém o status`, async () => {
      const result = await importWith(status, { error })
      assert.equal(result.status, status)
      assert.deepEqual(result.body, { error })
      assert.deepEqual(testGlobals.__dev1105Calls, [{ courseId: 123 }])
    })
  }

  test('prefere error a message quando a API manda os dois', async () => {
    const result = await importWith(400, {
      error: 'Arquivo muito grande. Tamanho máximo: 10MB',
      message: 'Bad Request',
    })
    assert.equal(
      result.body.error,
      'Arquivo muito grande. Tamanho máximo: 10MB'
    )
  })
})

describe('POST /api/enrollments/[course-id]/import: outros formatos de recusa', () => {
  test('lê message quando a API responde no formato { message, code }', async () => {
    const result = await importWith(400, {
      code: 400,
      message: 'Planilha sem a coluna cpf',
    })
    assert.equal(result.status, 400)
    assert.deepEqual(result.body, { error: 'Planilha sem a coluna cpf' })
  })

  test('repassa o texto puro do gateway', async () => {
    const result = await importWith(
      403,
      'denied by ext_authz: authentication required'
    )
    assert.equal(result.status, 403)
    assert.deepEqual(result.body, {
      error: 'denied by ext_authz: authentication required',
    })
  })

  test('extrai o texto da página HTML do gateway', async () => {
    const result = await importWith(403, HTML_EXT_AUTHZ)
    assert.equal(result.status, 403)
    assert.deepEqual(result.body, {
      error: 'Acesso negado denied by ext_authz: JWT validation failed',
    })
  })

  test('página HTML que só diz "403 Forbidden" vira mensagem de permissão', async () => {
    const result = await importWith(403, HTML_FORBIDDEN)
    assert.equal(result.status, 403)
    assert.deepEqual(result.body, {
      error: 'Sem permissão para importar inscrições (403)',
    })
  })

  test('limita a mensagem longa da API', async () => {
    const result = await importWith(400, { error: 'a'.repeat(1000) })
    const message = result.body.error
    assert.equal(typeof message, 'string')
    assert.equal((message as string).length, 300)
    assert.ok((message as string).endsWith('…'))
  })

  const semMotivo: { name: string; data: unknown }[] = [
    { name: 'corpo vazio', data: '' },
    { name: 'corpo nulo', data: null },
    { name: 'objeto sem mensagem', data: { code: 400 } },
    { name: 'error que não é texto', data: { error: 42 } },
    { name: 'página HTML sem texto', data: '<html><body></body></html>' },
  ]

  for (const { name, data } of semMotivo) {
    test(`sem motivo (${name}), mantém o texto genérico com o status`, async () => {
      const result = await importWith(502, data)
      assert.equal(result.status, 502)
      assert.deepEqual(result.body, {
        error: 'Erro 502 ao importar inscrições',
      })
    })
  }
})

describe('POST /api/enrollments/[course-id]/import: o que não muda', () => {
  test('202 repassa o corpo do job', async () => {
    const result = await importWith(202, { job_id: 'job-sintetico-1' })
    assert.equal(result.status, 202)
    assert.deepEqual(result.body, { job_id: 'job-sintetico-1' })
  })

  test('falha ao chamar a API vira 500 genérico, sem vazar a causa', async () => {
    testGlobals.__dev1105Throws = true
    const response = await route.POST(importRequest(), { params: params() })
    assert.equal(response.status, 500)
    assert.deepEqual(await response.json(), {
      error: 'Erro interno ao importar inscrições',
    })
  })
})
