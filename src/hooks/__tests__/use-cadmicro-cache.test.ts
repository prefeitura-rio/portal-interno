import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'

// CadMicro: o cache das consultas com um QueryClient de verdade e o `fetch`
// substituído. Prova que repetir a consulta dentro da validade não chama o BFF
// (cada chamada é uma leitura na auditoria do RMI) e que nada de cache vaza
// para fora da memória da aba.

const SRC_ROOT = new URL('../../', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      return nextResolve(
        new URL(`${specifier.slice(2)}.ts`, SRC_ROOT).href,
        context
      )
    }
    return nextResolve(specifier, context)
  },
})

const { QueryClient, skipToken } = await import('@tanstack/react-query')
const { cadmicroKeys, pessoaQueryOptions, serieQueryOptions } = await import(
  '../use-cadmicro.ts'
)

// CPFs sintéticos (dígitos verificadores válidos, sem titular real)
const CPF = '52998224725'
const OUTRO_CPF = '11144477735'
const MIN = 60 * 1000

const PESSOA = {
  person: { cpf: CPF, name: 'Ana', phone: '', email: '' },
  vehicles: [],
}
const SERIE = {
  serialNormalized: 'AB123',
  alert: {
    level: 'none',
    activeRecords: 1,
    distinctOwners: 1,
    lowConfidence: false,
  },
  records: [],
  previousRecords: [],
  truncated: false,
}

const originalFetch = globalThis.fetch
let urls: string[] = []
let respond: (url: string) => Response
let client: InstanceType<typeof QueryClient>

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  urls = []
  respond = url =>
    url.includes('/pessoas/') ? json(200, PESSOA) : json(200, SERIE)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input))
    return respond(String(input))
  }) as typeof fetch
  client = new QueryClient()
})

afterEach(() => {
  client.clear()
  globalThis.fetch = originalFetch
  mock.timers.reset()
})

describe('consulta por CPF', () => {
  test('a segunda consulta do mesmo CPF vem do cache, sem chamar o BFF', async () => {
    await client.fetchQuery(pessoaQueryOptions(CPF))
    const again = await client.fetchQuery(pessoaQueryOptions(CPF))
    assert.equal(urls.length, 1)
    assert.equal(again.person.name, 'Ana')
    assert.deepEqual(urls, [`/api/cadmicro/pessoas/${CPF}`])
  })

  test('CPF com máscara e só dígitos são a mesma consulta', async () => {
    await client.fetchQuery(pessoaQueryOptions('529.982.247-25'))
    await client.fetchQuery(pessoaQueryOptions(CPF))
    assert.equal(urls.length, 1)
    assert.deepEqual(
      pessoaQueryOptions('529.982.247-25').queryKey,
      cadmicroKeys.pessoa(CPF)
    )
  })

  test('outro CPF é outra consulta', async () => {
    await client.fetchQuery(pessoaQueryOptions(CPF))
    await client.fetchQuery(pessoaQueryOptions(OUTRO_CPF))
    assert.equal(urls.length, 2)
  })

  test('depois dos 10 min do staleTime, consulta de novo', async () => {
    mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
    await client.fetchQuery(pessoaQueryOptions(CPF))
    mock.timers.tick(10 * MIN - 1000)
    await client.fetchQuery(pessoaQueryOptions(CPF))
    assert.equal(urls.length, 1, 'ainda fresco aos 9min59s')
    mock.timers.tick(2000)
    await client.fetchQuery(pessoaQueryOptions(CPF))
    assert.equal(urls.length, 2, 'velho aos 10min01s')
  })

  test('o cache só guarda o dado por 10 min depois de ninguém usar (gcTime = staleTime)', () => {
    const options = pessoaQueryOptions(CPF)
    assert.equal(options.staleTime, 10 * MIN)
    assert.equal(options.gcTime, 10 * MIN)
  })

  test('CPF incompleto ou inválido não consulta: queryFn é skipToken', () => {
    for (const cpf of [
      '',
      '123',
      '52998224724',
      '00000000000',
      null,
      undefined,
    ]) {
      assert.equal(pessoaQueryOptions(cpf).queryFn, skipToken, String(cpf))
    }
    assert.notEqual(pessoaQueryOptions(CPF).queryFn, skipToken)
    assert.equal(urls.length, 0)
  })
})

describe('404 "sem equipamento" é dado em cache, não erro', () => {
  const NAO_ENCONTRADA = { error: 'Pessoa não encontrada ou sem equipamento.' }

  test('devolve null e a segunda consulta não chama o BFF', async () => {
    respond = () => json(404, NAO_ENCONTRADA)
    assert.equal(await client.fetchQuery(pessoaQueryOptions(CPF)), null)
    assert.equal(await client.fetchQuery(pessoaQueryOptions(CPF)), null)
    assert.equal(urls.length, 1)
    assert.equal(
      client.getQueryState(cadmicroKeys.pessoa(CPF))?.status,
      'success'
    )
  })

  test('o 404 da flag desligada continua sendo erro, e não é guardado como "sem equipamento"', async () => {
    respond = () => json(404, { error: 'Recurso não encontrado.' })
    await assert.rejects(
      client.fetchQuery(pessoaQueryOptions(CPF)),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 404)
        return true
      }
    )
    assert.equal(client.getQueryData(cadmicroKeys.pessoa(CPF)), undefined)
  })

  test('outros erros (403, 503) continuam erro, sem dado em cache', async () => {
    for (const status of [403, 503, 502]) {
      client.clear()
      respond = () => json(status, { error: 'x' })
      await assert.rejects(
        client.fetchQuery({ ...pessoaQueryOptions(CPF), retry: false })
      )
      assert.equal(
        client.getQueryData(cadmicroKeys.pessoa(CPF)),
        undefined,
        String(status)
      )
    }
  })
})

describe('consulta por nº de série', () => {
  test('a segunda consulta vem do cache', async () => {
    await client.fetchQuery(serieQueryOptions('AB-123'))
    await client.fetchQuery(serieQueryOptions('AB-123'))
    assert.equal(urls.length, 1)
    assert.deepEqual(urls, ['/api/cadmicro/equipamentos?serie=AB-123'])
  })

  test('"ab-123", "AB-123" e "AB123" compartilham a consulta (forma normalizada do RMI)', async () => {
    await client.fetchQuery(serieQueryOptions('ab-123'))
    await client.fetchQuery(serieQueryOptions('AB-123'))
    await client.fetchQuery(serieQueryOptions('AB123'))
    assert.equal(urls.length, 1)
  })

  test('O/0 e I/1 não se unem: são consultas diferentes', async () => {
    await client.fetchQuery(serieQueryOptions('AB-O1'))
    await client.fetchQuery(serieQueryOptions('AB-01'))
    assert.equal(urls.length, 2)
  })

  test('vale 2 min e depois consulta de novo', async () => {
    mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
    await client.fetchQuery(serieQueryOptions('AB-123'))
    mock.timers.tick(2 * MIN - 1000)
    await client.fetchQuery(serieQueryOptions('AB-123'))
    assert.equal(urls.length, 1)
    mock.timers.tick(2000)
    await client.fetchQuery(serieQueryOptions('AB-123'))
    assert.equal(urls.length, 2)
    assert.equal(serieQueryOptions('AB-123').gcTime, 2 * MIN)
  })

  test('número inválido não consulta', () => {
    for (const serie of ['', 'AB1', '----', 'AB 123', null, undefined]) {
      assert.equal(serieQueryOptions(serie).queryFn, skipToken, String(serie))
    }
  })

  test('o cache da série não se mistura com o da pessoa', () => {
    assert.notDeepEqual(cadmicroKeys.serie('AB123'), cadmicroKeys.pessoa(CPF))
  })
})

describe('nova tentativa', () => {
  test('uma vez, só para erro de rede ou 5xx; 4xx nunca (cada tentativa é uma leitura auditada)', () => {
    const retry = pessoaQueryOptions(CPF).retry as (
      n: number,
      e: unknown
    ) => boolean
    const erro = (status: number | null) =>
      Object.assign(new Error('x'), { status })
    assert.equal(retry(0, erro(null)), true)
    assert.equal(retry(0, erro(503)), true)
    assert.equal(retry(1, erro(503)), false)
    for (const status of [400, 401, 403, 404])
      assert.equal(retry(0, erro(status)), false)
  })
})

describe('o cache não sai da memória da aba', () => {
  const files = [
    '../use-cadmicro.ts',
    '../../app/(private)/(app)/cadmicro/components/consulta-cadmicro.tsx',
    '../../app/(private)/(app)/cadmicro/[cpf]/page.tsx',
  ]
  const source = (path: string) =>
    readFileSync(new URL(path, import.meta.url), 'utf8')

  test('sem persistência, sem cache de servidor e sem pré-busca de pessoa não aberta', () => {
    for (const path of files) {
      const code = source(path)
      assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB/, path)
      assert.doesNotMatch(
        code,
        /persistQueryClient|createSyncStoragePersister/,
        path
      )
      assert.doesNotMatch(
        code,
        /unstable_cache|['"]use cache['"]|HydrationBoundary/,
        path
      )
      assert.doesNotMatch(code, /prefetchQuery/, path)
    }
  })

  test('"Pesquisar" de novo usa o cache (fetchQuery), não invalida', () => {
    const consulta = source(files[1])
    assert.doesNotMatch(consulta, /invalidateQueries/)
    assert.equal(consulta.match(/queryClient\.fetchQuery\(/g)?.length, 2)
  })

  test('renovar as URLs aproveita a busca em andamento em vez de cancelá-la', () => {
    assert.match(source(files[0]), /refetch\(\{ cancelRefetch: false \}\)/)
  })
})
