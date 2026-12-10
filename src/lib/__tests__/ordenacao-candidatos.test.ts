import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

// Ranking de candidatos da vaga: a lista ordena por data (padrão) ou pela
// pontuação que o app-go-api calcula (`ordenar=pontuacao`). O recrutador vê a
// nota total ao lado do candidato, mas não o detalhamento por critério
// (resposta do produto, 27/11/2026).

const {
  COLUNA_PONTUACAO,
  ORDENACAO_LOCAL_POR_DATA,
  colunasVisiveisPara,
  formatarNota,
  lerOrdenacao,
  notaTotal,
  ordenacaoAoOrdenarColuna,
  ordenacaoLocalPara,
  parametroOrdenarDaApi,
} = await import('../ordenacao-candidatos.ts')

const VAGA = '0b6f3b0e-0000-4000-8000-000000000002'

describe('lerOrdenacao', () => {
  test('reconhece a pontuação', () => {
    assert.equal(lerOrdenacao('pontuacao'), 'pontuacao')
  })

  test('qualquer outro valor fica em mais recentes', () => {
    for (const valor of [
      'recentes',
      '',
      null,
      undefined,
      'nome',
      'PONTUACAO',
    ]) {
      assert.equal(lerOrdenacao(valor), 'recentes')
    }
  })
})

describe('parametroOrdenarDaApi (BFF)', () => {
  test('repassa a pontuação quando há vaga', () => {
    assert.equal(parametroOrdenarDaApi('pontuacao', VAGA), 'pontuacao')
  })

  test('sem vaga não repassa: a API exige vagaId para pontuar', () => {
    assert.equal(parametroOrdenarDaApi('pontuacao', null), undefined)
    assert.equal(parametroOrdenarDaApi('pontuacao', ''), undefined)
  })

  test('mais recentes é o padrão da API e não precisa ir', () => {
    assert.equal(parametroOrdenarDaApi('recentes', VAGA), undefined)
    assert.equal(parametroOrdenarDaApi(null, VAGA), undefined)
    assert.equal(parametroOrdenarDaApi('qualquer', VAGA), undefined)
  })
})

describe('ordenação local da tabela', () => {
  test('por data mostra a seta na data de inscrição, mais nova primeiro', () => {
    assert.deepEqual(ordenacaoLocalPara('recentes'), [
      { id: 'enrollmentDate', desc: true },
    ])
    assert.deepEqual(ORDENACAO_LOCAL_POR_DATA, ordenacaoLocalPara('recentes'))
  })

  test('na pontuação nenhuma coluna reordena a página', () => {
    assert.deepEqual(ordenacaoLocalPara('pontuacao'), [])
  })

  test('ordenar por uma coluna sai do ranking', () => {
    assert.equal(
      ordenacaoAoOrdenarColuna('pontuacao', [
        { id: 'candidateName', desc: false },
      ]),
      'recentes'
    )
  })

  test('limpar a ordenação da coluna mantém a ordem escolhida', () => {
    assert.equal(ordenacaoAoOrdenarColuna('pontuacao', []), 'pontuacao')
    assert.equal(ordenacaoAoOrdenarColuna('recentes', []), 'recentes')
  })
})

describe('nota do candidato', () => {
  test('pega só o total da pontuação da API', () => {
    assert.equal(
      notaTotal({
        total: 4.75,
        criterios_especiais: 1,
        criterios: [{ criterio: 'genero', pontos: 2, especial: true }],
      }),
      4.75
    )
    assert.equal(notaTotal({ total: 0 }), 0)
  })

  test('sem pontuação (lista por data) fica sem nota', () => {
    for (const valor of [undefined, null, {}, { total: 'x' }, 3]) {
      assert.equal(notaTotal(valor), null)
    }
  })

  test('formata no padrão brasileiro com até duas casas', () => {
    assert.equal(formatarNota(4.75), '4,75')
    assert.equal(formatarNota(6), '6')
    assert.equal(formatarNota(0.5), '0,5')
  })
})

describe('coluna da nota na tabela', () => {
  test('aparece no ranking', () => {
    assert.deepEqual(colunasVisiveisPara('pontuacao', {}), {
      [COLUNA_PONTUACAO]: true,
    })
  })

  test('some em mais recentes', () => {
    assert.deepEqual(colunasVisiveisPara('recentes', {}), {
      [COLUNA_PONTUACAO]: false,
    })
  })

  test('ignora o que estiver guardado para a nota e mantém as outras colunas', () => {
    const guardado = { etapa_id: false, cpf: true, [COLUNA_PONTUACAO]: true }
    assert.deepEqual(colunasVisiveisPara('recentes', guardado), {
      etapa_id: false,
      cpf: true,
      [COLUNA_PONTUACAO]: false,
    })
    assert.deepEqual(
      colunasVisiveisPara('pontuacao', {
        ...guardado,
        [COLUNA_PONTUACAO]: false,
      }),
      { etapa_id: false, cpf: true, [COLUNA_PONTUACAO]: true }
    )
  })

  test('não altera a visibilidade recebida', () => {
    const guardado = { cpf: true }
    colunasVisiveisPara('pontuacao', guardado)
    assert.deepEqual(guardado, { cpf: true })
  })

  const tabela = readFileSync(
    new URL(
      '../../app/(private)/(app)/gorio/components/candidates-table.tsx',
      import.meta.url
    ),
    'utf8'
  )
  const colunaNota = (() => {
    const inicio = tabela.indexOf('id: COLUNA_PONTUACAO')
    return tabela.slice(inicio, tabela.indexOf('\n      },', inicio))
  })()

  test('a tabela usa a regra para a visibilidade', () => {
    assert.match(
      tabela,
      /columnVisibility: colunasVisiveisPara\(ordenacao, columnVisibility\)/
    )
  })

  test('a coluna não ordena, não aparece no menu Colunas e mostra a nota formatada', () => {
    assert.ok(colunaNota.length > 0, 'coluna da nota não encontrada na tabela')
    assert.match(colunaNota, /enableSorting: false/)
    assert.match(colunaNota, /enableHiding: false/)
    assert.match(colunaNota, /formatarNota\(nota\)/)
  })
})

describe('BFF de candidaturas', () => {
  const routeSource = readFileSync(
    new URL(
      '../../app/api/empregabilidade/candidaturas/route.ts',
      import.meta.url
    ),
    'utf8'
  )

  // A regra do ordenar (ranking só dentro de uma vaga) tem teste de
  // comportamento em parametros-candidaturas.test.ts.
  test('repassa o ordenar pela regra da vaga', () => {
    assert.match(routeSource, /parametrosDaApiDeCandidaturas\(/)
  })

  test('devolve só a nota total, sem o detalhamento por critério', () => {
    assert.match(routeSource, /pontuacao: notaTotal\(c\.pontuacao\)/)
    assert.doesNotMatch(routeSource, /criterios/)
    // A pontuação da API só passa por notaTotal: nenhum outro uso de c.pontuacao.
    assert.equal(routeSource.match(/c\.pontuacao\b/g)?.length, 1)
  })
})
