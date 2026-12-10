import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { registerSrcLoader } from './support/register-src-loader.ts'

// Lista de candidatos da vaga: "Status" e "Etapa" saem da barra da tabela e
// viram itens do modal "Filtrar", aplicados como as outras etiquetas. Vão à
// API pelos parâmetros próprios da lista (`status`, `etapa_id`), não pelos
// filtros avançados que o banco de currículos também usa.

const FILTRO_URL = new URL(
  '../../app/(private)/(app)/gorio/components/filtro-candidatos/filtro-candidatos.ts',
  import.meta.url
)

registerSrcLoader()
const {
  FILTRO_VAZIO,
  aplicarFiltroNaUrl,
  etiquetasDoFiltro,
  filtroParaParametros,
  opcoesDeEtapa,
  statusEEtapaDoFiltro,
} = await import(FILTRO_URL.href)

describe('status e etapa no filtro de candidatos da vaga', () => {
  test('sem status nem etapa, nada vai à API', () => {
    assert.deepEqual(statusEEtapaDoFiltro(FILTRO_VAZIO), {
      status: undefined,
      etapa_id: undefined,
    })
  })

  test('o status vai como lista de um item e a etapa pelo id', () => {
    assert.deepEqual(
      statusEEtapaDoFiltro({
        generos: [],
        status: 'pending',
        etapaId: 'etapa-2',
      }),
      { status: ['pending'], etapa_id: 'etapa-2' }
    )
  })

  test('status e etapa ficam fora dos filtros avançados e da URL do banco', () => {
    const filtro = { generos: [], status: 'approved', etapaId: 'etapa-2' }
    assert.deepEqual(filtroParaParametros(filtro), {})
    const url = aplicarFiltroNaUrl(new URLSearchParams(), filtro)
    assert.equal(url.toString(), '')
  })

  test('cada um vira uma etiqueta com o rótulo da tabela e o nome da etapa', () => {
    const etiquetas = etiquetasDoFiltro(
      { generos: [], status: 'rejected', etapaId: 'etapa-2' },
      { etapa: 'Entrevista' }
    )
    assert.deepEqual(
      etiquetas.map((e: { rotulo: string }) => e.rotulo),
      ['Status: Recusado', 'Etapa: Entrevista']
    )
  })

  test('remover a etiqueta tira só aquele filtro', () => {
    const filtro = {
      generos: [],
      pcd: 'sim',
      status: 'pending',
      etapaId: 'etapa-2',
    }
    const etiquetas = etiquetasDoFiltro(filtro, {})
    const status = etiquetas.find(
      (e: { chave: string }) => e.chave === 'status'
    )
    const etapa = etiquetas.find((e: { chave: string }) => e.chave === 'etapa')
    assert.deepEqual(status.remover(filtro), { ...filtro, status: undefined })
    assert.deepEqual(etapa.remover(filtro), { ...filtro, etapaId: undefined })
  })

  test('a etapa sem nome conhecido ainda aparece aplicada', () => {
    const [etapa] = etiquetasDoFiltro({ generos: [], etapaId: 'x' }, {})
    assert.equal(etapa.rotulo, 'Etapa: selecionada')
  })
})

describe('opções do select "Etapa" no filtro da vaga', () => {
  const ETAPAS = [
    { id: 'e1', titulo: 'Análise de currículo', ordem: 2 },
    { id: 'e2', ordem: 3 },
  ]

  test('cada etapa da vaga vira uma opção; sem título, usa a ordem', () => {
    assert.deepEqual(opcoesDeEtapa(ETAPAS, []), [
      { valor: 'e1', rotulo: 'Análise de currículo' },
      { valor: 'e2', rotulo: 'Etapa 3' },
    ])
  })

  test('resultado sem candidatos mantém as opções que já estavam no select', () => {
    const anteriores = opcoesDeEtapa(ETAPAS, [])
    assert.equal(opcoesDeEtapa(undefined, anteriores), anteriores)
    assert.equal(opcoesDeEtapa([], anteriores), anteriores)
  })

  test('etapas novas substituem as anteriores', () => {
    const anteriores = [{ valor: 'velha', rotulo: 'Velha' }]
    assert.deepEqual(
      opcoesDeEtapa([{ id: 'e9', titulo: 'Entrevista', ordem: 1 }], anteriores),
      [{ valor: 'e9', rotulo: 'Entrevista' }]
    )
  })

  test('antes da primeira resposta não há opções', () => {
    assert.deepEqual(opcoesDeEtapa(undefined, []), [])
  })
})
