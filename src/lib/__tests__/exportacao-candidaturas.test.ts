import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { registerSrcLoader } from './support/register-src-loader.ts'

// DEV-1178: "Exportar XLSX" da vaga saía só com as 10 candidaturas mais
// recentes. A tela pedia perPage=10000, o BFF repassava pageSize=10000 e a API
// de candidaturas, acima de 1000, volta para 10 sem dar erro. Os testes ligam a
// exportação ao BFF e a uma API que segue essa regra, como em produção.

const EXPORTACAO_URL = new URL('../exportacao-candidaturas.ts', import.meta.url)
const PARAMETROS_URL = new URL('../parametros-candidaturas.ts', import.meta.url)

registerSrcLoader()
const {
  CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO,
  buscarTodasAsCandidaturas,
  paginaDeCandidaturas,
} = await import(EXPORTACAO_URL.href)
const {
  PAGE_SIZE_MAXIMO_DA_API,
  parametrosDaApiDeCandidaturas,
  parametrosDaListaDeCandidatos,
} = await import(PARAMETROS_URL.href)

interface Candidatura {
  id: string
}

interface PedidoAApi {
  page?: number
  pageSize?: number
}

/** A API de candidaturas (Go): `pageSize` fora de 1–1000 volta para 10. */
function apiDeCandidaturas(total: number) {
  // Mais recentes primeiro: a candidatura `total` é a última a chegar.
  const todas: Candidatura[] = Array.from({ length: total }, (_, i) => ({
    id: `c${total - i}`,
  }))
  const pedidos: PedidoAApi[] = []
  return {
    pedidos,
    listar({ page = 1, pageSize = 10 }: PedidoAApi) {
      pedidos.push({ page, pageSize })
      const tamanho = pageSize < 1 || pageSize > 1000 ? 10 : pageSize
      const inicio = (page - 1) * tamanho
      return {
        data: todas.slice(inicio, inicio + tamanho),
        meta: {
          page,
          page_size: tamanho,
          total,
          total_pages: Math.ceil(total / tamanho),
        },
      }
    },
  }
}

/** O BFF: query string da tela → parâmetros da API → `candidatos` e `pagination`. */
function bffSobre(api: ReturnType<typeof apiDeCandidaturas>) {
  return (query: URLSearchParams) => {
    const params = parametrosDaApiDeCandidaturas(
      new URL(`http://localhost/api/empregabilidade/candidaturas?${query}`)
        .searchParams
    )
    const { data, meta } = api.listar(params)
    return {
      candidatos: data,
      pagination: {
        page: meta.page,
        perPage: meta.page_size,
        total: meta.total,
        totalPages: meta.total_pages,
      },
    }
  }
}

/** A página que a tela busca no BFF para a exportação. */
function paginaDaTela(bff: ReturnType<typeof bffSobre>) {
  return async (page: number, perPage: number) => {
    const query = parametrosDaListaDeCandidatos({
      empregabilidadeId: 'vaga-1',
      page,
      perPage,
    })
    const json = bff(query)
    return paginaDeCandidaturas(json.candidatos, json.pagination)
  }
}

describe('a API de candidaturas que a exportação encontra', () => {
  test('pageSize acima de 1000 volta para 10, sem erro (o que quebrava a exportação)', () => {
    const api = apiDeCandidaturas(356)
    const resposta = api.listar({ page: 1, pageSize: 10000 })
    assert.equal(resposta.data.length, 10)
    assert.equal(resposta.meta.total, 356)
    assert.equal(resposta.meta.total_pages, 36)
  })

  test('o BFF segura o pedido antigo da tela (perPage=10000) no teto: 1000 por página, com a paginação certa', () => {
    const bff = bffSobre(apiDeCandidaturas(2600))
    const json = bff(new URLSearchParams('id_vaga=vaga-1&perPage=10000'))
    assert.equal(json.candidatos.length, 1000)
    assert.deepEqual(json.pagination, {
      page: 1,
      perPage: 1000,
      total: 2600,
      totalPages: 3,
    })
  })

  test('a exportação nunca pede mais que o teto da API', () => {
    assert.ok(CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO >= 1)
    assert.ok(CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO <= PAGE_SIZE_MAXIMO_DA_API)
  })
})

describe('Exportar XLSX: todas as candidaturas da vaga', () => {
  for (const total of [0, 1, 10, 11, 356, 500, 501, 1000, 1001, 2600]) {
    test(`vaga com ${total} candidaturas`, async () => {
      const api = apiDeCandidaturas(total)
      const exportadas = await buscarTodasAsCandidaturas(
        paginaDaTela(bffSobre(api))
      )

      assert.equal(exportadas.total, total)
      assert.equal(exportadas.candidatos.length, total)
      const ids = exportadas.candidatos.map((c: Candidatura) => c.id)
      assert.equal(new Set(ids).size, total)
      // Cada candidatura aparece uma vez, da mais recente para a mais antiga.
      assert.deepEqual(
        ids,
        Array.from({ length: total }, (_, i) => `c${total - i}`)
      )
    })
  }

  test('todo pedido à API respeita o teto: nenhuma página cai nos 10 silenciosos', async () => {
    const api = apiDeCandidaturas(1200)
    await buscarTodasAsCandidaturas(paginaDaTela(bffSobre(api)))

    assert.equal(api.pedidos.length, 3)
    for (const pedido of api.pedidos) {
      assert.equal(pedido.pageSize, CANDIDATURAS_POR_PAGINA_NA_EXPORTACAO)
    }
    assert.deepEqual(
      api.pedidos.map(p => p.page),
      [1, 2, 3]
    )
  })

  test('uma vaga que cabe numa página faz um pedido só', async () => {
    const api = apiDeCandidaturas(40)
    await buscarTodasAsCandidaturas(paginaDaTela(bffSobre(api)))
    assert.equal(api.pedidos.length, 1)
  })
})

describe('Exportar XLSX: a planilha incompleta não sai como se estivesse completa', () => {
  const candidaturas = (de: number, ate: number): Candidatura[] =>
    Array.from({ length: ate - de + 1 }, (_, i) => ({ id: `c${de + i}` }))

  test('página que volta vazia antes do fim recusa a planilha e diz quantas linhas teria', async () => {
    const paginas = [
      paginaDeCandidaturas(candidaturas(1, 500), {
        total: 1200,
        totalPages: 3,
      }),
      paginaDeCandidaturas([], { total: 1200, totalPages: 3 }),
    ]
    await assert.rejects(
      buscarTodasAsCandidaturas(async (page: number) => paginas[page - 1]),
      /só 500 de 1200 candidaturas/
    )
  })

  test('API que devolve menos linhas que o total recusa a planilha', async () => {
    const paginas = [
      paginaDeCandidaturas(candidaturas(1, 500), {
        total: 700,
        totalPages: 2,
      }),
      paginaDeCandidaturas(candidaturas(501, 650), {
        total: 700,
        totalPages: 2,
      }),
    ]
    await assert.rejects(
      buscarTodasAsCandidaturas(async (page: number) => paginas[page - 1]),
      /só 650 de 700 candidaturas/
    )
  })

  test('falha ao buscar uma página interrompe a exportação', async () => {
    await assert.rejects(
      buscarTodasAsCandidaturas(async (page: number) => {
        if (page === 2) throw new Error('Falha ao buscar candidaturas')
        return paginaDeCandidaturas(candidaturas(1, 500), {
          total: 1200,
          totalPages: 3,
        })
      }),
      /Falha ao buscar candidaturas/
    )
  })

  test('candidatura repetida entre páginas (chegou outra durante a exportação) sai uma vez só', async () => {
    const paginas = [
      paginaDeCandidaturas(candidaturas(1, 500), { total: 501, totalPages: 2 }),
      // A página 2 repete a última da 1 porque a lista andou uma posição.
      paginaDeCandidaturas(candidaturas(500, 501), {
        total: 501,
        totalPages: 2,
      }),
    ]
    const { candidatos } = await buscarTodasAsCandidaturas(
      async (page: number) => paginas[page - 1]
    )
    assert.equal(candidatos.length, 501)
    assert.equal(new Set(candidatos.map((c: Candidatura) => c.id)).size, 501)
  })

  test('repetida e com outra faltando: continua recusando', async () => {
    const paginas = [
      paginaDeCandidaturas(candidaturas(1, 500), { total: 501, totalPages: 2 }),
      paginaDeCandidaturas(candidaturas(500, 500), {
        total: 501,
        totalPages: 2,
      }),
    ]
    await assert.rejects(
      buscarTodasAsCandidaturas(async (page: number) => paginas[page - 1]),
      /só 500 de 501 candidaturas/
    )
  })
})

describe('página de candidaturas vinda do BFF', () => {
  test('lê o total e as páginas da paginação', () => {
    const pagina = paginaDeCandidaturas([{ id: 'a' }], {
      total: 356,
      totalPages: 1,
    })
    assert.deepEqual(pagina.pagination, { total: 356, totalPages: 1 })
  })

  test('sem paginação (ou inválida), a página vale como a lista inteira', () => {
    const candidatos = [{ id: 'a' }, { id: 'b' }]
    for (const pagination of [
      undefined,
      null,
      {},
      { total: 0, totalPages: 0 },
      { total: -4, totalPages: 1.5 },
      { total: '9' as unknown as number },
    ]) {
      assert.deepEqual(
        paginaDeCandidaturas(candidatos, pagination).pagination,
        {
          total: 2,
          totalPages: 1,
        }
      )
    }
  })
})
