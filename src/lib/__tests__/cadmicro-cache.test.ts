import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// CadMicro: política de cache no navegador. O dado é pessoal e cada consulta é
// uma leitura na auditoria do RMI: o cache evita repetir a chamada, mas com
// tempos curtos e sem renovar URL assinada à toa.

const {
  ARQUIVOS_RENOVAR_APOS_MS,
  PESSOA_STALE_TIME_MS,
  RENOVACAO_INTERVALO_MS,
  SERIE_STALE_TIME_MS,
  devePedirNovasUrls,
} = await import('../cadmicro-cache.ts')

const MIN = 60 * 1000
const AGORA = 1_800_000_000_000

describe('tempos de cache', () => {
  test('pessoa: 10 min, abaixo dos 15 min de validade da URL assinada', () => {
    assert.equal(PESSOA_STALE_TIME_MS, 10 * MIN)
    assert.ok(PESSOA_STALE_TIME_MS < 15 * MIN)
  })

  test('nº de série: 2 min', () => {
    assert.equal(SERIE_STALE_TIME_MS, 2 * MIN)
  })

  test('renovar só depois de a pessoa ficar velha e antes de a URL vencer', () => {
    assert.ok(ARQUIVOS_RENOVAR_APOS_MS >= PESSOA_STALE_TIME_MS)
    assert.ok(ARQUIVOS_RENOVAR_APOS_MS < 15 * MIN)
    assert.equal(ARQUIVOS_RENOVAR_APOS_MS, 12 * MIN)
  })
})

describe('devePedirNovasUrls: imagem que não carregou', () => {
  const pedir = (
    idadeMs: number,
    ultimaRenovacao = 0,
    dataUpdatedAt?: number
  ) =>
    devePedirNovasUrls({
      dataUpdatedAt: dataUpdatedAt ?? AGORA - idadeMs,
      ultimaRenovacao,
      agora: AGORA,
    })

  test('dado recente: a falha é do arquivo, não do vencimento, e não repete a consulta', () => {
    for (const idade of [0, 1 * MIN, 5 * MIN, 11 * MIN, 12 * MIN - 1]) {
      assert.equal(pedir(idade), false, `${idade / MIN} min`)
    }
  })

  test('dado velho o bastante: a assinatura pode ter vencido, então renova', () => {
    for (const idade of [12 * MIN, 14 * MIN, 30 * MIN]) {
      assert.equal(pedir(idade), true, `${idade / MIN} min`)
    }
  })

  test('nunca renova duas vezes dentro do intervalo, mesmo com a consulta falhando', () => {
    const idade = 20 * MIN
    assert.equal(pedir(idade, AGORA - (RENOVACAO_INTERVALO_MS - 1)), false)
    assert.equal(pedir(idade, AGORA - RENOVACAO_INTERVALO_MS), true)
    assert.equal(pedir(idade, AGORA - 1), false)
  })

  test('sem dado não há o que renovar', () => {
    for (const dataUpdatedAt of [undefined, 0, -1]) {
      assert.equal(
        devePedirNovasUrls({ dataUpdatedAt, ultimaRenovacao: 0, agora: AGORA }),
        false,
        String(dataUpdatedAt)
      )
    }
  })
})
