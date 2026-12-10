import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { registerSrcLoader } from './support/register-src-loader.ts'

// Lista de candidatos da vaga: o que sai do modal "Filtrar" e do "Ordenar por"
// passa por duas montagens de parâmetros, a do navegador (hook → BFF) e a do
// BFF (rota → API de candidaturas). Os testes de cadeia ligam as duas como a
// tela faz, do filtro escolhido até o que chega à API.

const FILTRO_URL = new URL(
  '../../app/(private)/(app)/gorio/components/filtro-candidatos/filtro-candidatos.ts',
  import.meta.url
)
const PARAMETROS_URL = new URL('../parametros-candidaturas.ts', import.meta.url)

registerSrcLoader()
const { FILTRO_VAZIO, etiquetasDoFiltro, filtrosDaListaDeCandidatos } =
  await import(FILTRO_URL.href)
const {
  PAGE_SIZE_MAXIMO_DA_API,
  parametrosDaApiDeCandidaturas,
  parametrosDaListaDeCandidatos,
} = await import(PARAMETROS_URL.href)

/** O que a rota lê: a query string que o hook montou, vinda pela URL. */
function chegaNaRota(params: URLSearchParams): URLSearchParams {
  return new URL(
    `http://localhost/api/empregabilidade/candidaturas?${params.toString()}`
  ).searchParams
}

/** A cadeia inteira: filtro da tela → hook → rota → API de candidaturas. */
function daTelaAteApi(
  filtro: unknown,
  { busca = '', ordenar = 'recentes', page = 1 } = {}
) {
  const filters = filtrosDaListaDeCandidatos(filtro, busca, ordenar)
  const daLista = parametrosDaListaDeCandidatos({
    empregabilidadeId: 'vaga-1',
    page,
    perPage: 10,
    filters,
  })
  return parametrosDaApiDeCandidaturas(chegaNaRota(daLista))
}

describe('parâmetros que a lista de candidatos manda ao BFF', () => {
  test('sem filtros, só a página e a vaga', () => {
    const params = parametrosDaListaDeCandidatos({
      empregabilidadeId: 'vaga-1',
      page: 1,
      perPage: 10,
    })
    assert.equal(params.toString(), 'page=1&perPage=10&id_vaga=vaga-1')
  })

  test('status, etapa, busca, filtros avançados e ranking', () => {
    const params = parametrosDaListaDeCandidatos({
      empregabilidadeId: 'vaga-1',
      page: 2,
      perPage: 20,
      filters: {
        status: ['rejected', 'pending'],
        etapa_id: 'etapa-2',
        search: 'joão',
        candidato: { escolaridade: 'Médio completo', pcd: 'sim' },
        ordenar: 'pontuacao',
      },
    })
    assert.deepEqual(Object.fromEntries(params), {
      page: '2',
      perPage: '20',
      id_vaga: 'vaga-1',
      status: 'rejected',
      etapa_id: 'etapa-2',
      search: 'joão',
      escolaridade: 'Médio completo',
      pcd: 'sim',
      ordenar: 'pontuacao',
    })
  })

  test('a API aceita um status só: vai o primeiro', () => {
    const params = parametrosDaListaDeCandidatos({
      empregabilidadeId: 'vaga-1',
      page: 1,
      perPage: 10,
      filters: { status: ['approved', 'rejected'] },
    })
    assert.deepEqual(params.getAll('status'), ['approved'])
  })

  test('"Mais recentes" não manda ordenar: é a ordem padrão da API', () => {
    const params = parametrosDaListaDeCandidatos({
      empregabilidadeId: 'vaga-1',
      page: 1,
      perPage: 10,
      filters: { ordenar: 'recentes' },
    })
    assert.equal(params.has('ordenar'), false)
  })
})

describe('parâmetros que o BFF repassa à API de candidaturas', () => {
  test('sem página, começa na 1 com 10 por página', () => {
    assert.deepEqual(parametrosDaApiDeCandidaturas(new URLSearchParams()), {
      page: 1,
      pageSize: 10,
    })
  })

  test('aceita page_size no lugar de perPage', () => {
    const params = parametrosDaApiDeCandidaturas(
      new URLSearchParams('page=3&page_size=50')
    )
    assert.equal(params.page, 3)
    assert.equal(params.pageSize, 50)
  })

  test('nunca repassa à API um pageSize acima do teto dela (DEV-1178)', () => {
    // A API não dá erro acima de 1000: volta para 10 e a tela recebe 10 linhas.
    assert.equal(PAGE_SIZE_MAXIMO_DA_API, 1000)
    const pageSize = (perPage: string) =>
      parametrosDaApiDeCandidaturas(new URLSearchParams({ perPage })).pageSize
    assert.equal(pageSize('10000'), 1000)
    assert.equal(pageSize('1001'), 1000)
    assert.equal(pageSize('1000'), 1000)
    assert.equal(pageSize('999'), 999)
    assert.equal(
      parametrosDaApiDeCandidaturas(new URLSearchParams('page_size=5000'))
        .pageSize,
      1000
    )
  })

  test('tamanho de página inválido volta para o padrão de 10', () => {
    for (const perPage of ['0', '-3', 'abc', '2.5', '']) {
      assert.equal(
        parametrosDaApiDeCandidaturas(new URLSearchParams({ perPage }))
          .pageSize,
        10,
        `perPage=${perPage}`
      )
    }
  })

  test('o status vai com o nome do backend', () => {
    const nomes = Object.fromEntries(
      ['pending', 'approved', 'rejected', 'cancelled'].map(status => [
        status,
        parametrosDaApiDeCandidaturas(new URLSearchParams({ status })).status,
      ])
    )
    assert.deepEqual(nomes, {
      pending: 'candidatura_enviada',
      approved: 'aprovada',
      rejected: 'reprovada',
      cancelled: 'vaga_congelada',
    })
  })

  test('o ranking só vai à API dentro de uma vaga', () => {
    const naVaga = parametrosDaApiDeCandidaturas(
      new URLSearchParams('id_vaga=vaga-1&ordenar=pontuacao')
    )
    const semVaga = parametrosDaApiDeCandidaturas(
      new URLSearchParams('ordenar=pontuacao')
    )
    assert.equal(naVaga.ordenar, 'pontuacao')
    assert.equal(naVaga.vagaId, 'vaga-1')
    assert.equal('ordenar' in semVaga, false)
  })

  test('parâmetros que a API não conhece ficam de fora', () => {
    const params = parametrosDaApiDeCandidaturas(
      new URLSearchParams('id_vaga=vaga-1&etapa=x&statusEtapa=y')
    )
    assert.deepEqual(params, { page: 1, pageSize: 10, vagaId: 'vaga-1' })
  })
})

describe('da tela até a API: filtro e ordenação da lista de candidatos', () => {
  test('filtro vazio em "Mais recentes": só a vaga e a página', () => {
    assert.deepEqual(daTelaAteApi(FILTRO_VAZIO), {
      page: 1,
      pageSize: 10,
      vagaId: 'vaga-1',
    })
  })

  test('status, etapa, filtros avançados, busca e ranking chegam juntos', () => {
    const filtro = {
      ...FILTRO_VAZIO,
      generos: ['Mulher cisgênero', 'Não binário'],
      escolaridade: 'Médio completo',
      status: 'rejected',
      etapaId: 'etapa-2',
    }
    assert.deepEqual(
      daTelaAteApi(filtro, {
        busca: '  joão  ',
        ordenar: 'pontuacao',
        page: 2,
      }),
      {
        page: 2,
        pageSize: 10,
        vagaId: 'vaga-1',
        status: 'reprovada',
        etapa_id: 'etapa-2',
        search: 'joão',
        ordenar: 'pontuacao',
        genero: 'Mulher cisgênero,Não binário',
        escolaridade: 'Médio completo',
      }
    )
  })

  test('remover a etiqueta de status tira o status da chamada e mantém a etapa', () => {
    const filtro = { ...FILTRO_VAZIO, status: 'pending', etapaId: 'etapa-2' }
    const etiquetaStatus = etiquetasDoFiltro(filtro, {}).find(
      (e: { chave: string }) => e.chave === 'status'
    )
    const api = daTelaAteApi(etiquetaStatus.remover(filtro))
    assert.equal('status' in api, false)
    assert.equal(api.etapa_id, 'etapa-2')
  })

  test('voltar para "Mais recentes" tira o ranking da chamada', () => {
    const filtro = { ...FILTRO_VAZIO, etapaId: 'etapa-2' }
    assert.equal(
      daTelaAteApi(filtro, { ordenar: 'pontuacao' }).ordenar,
      'pontuacao'
    )
    assert.equal('ordenar' in daTelaAteApi(filtro), false)
  })
})
