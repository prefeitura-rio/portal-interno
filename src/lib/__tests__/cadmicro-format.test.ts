import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// CadMicro: textos e formatação da tela da fiscalização. Dados sintéticos.

const {
  AVISO_POUCO_CONFIAVEL,
  NAO_INFORMADO,
  MENSAGEM_SEM_CONEXAO,
  MENSAGEM_ERRO_GENERICO,
  apelidoDoEquipamento,
  contagemDeResultados,
  formatarData,
  hrefDaBuscaPorSerie,
  hrefDoEquipamento,
  idDoEquipamento,
  mailHref,
  mensagemDeErroDaConsulta,
  resumoDoEquipamento,
  rotuloDoSeloDeAlerta,
  telHref,
  textoDoAlertaDaSerie,
  textoOuNaoInformado,
  tituloDoEquipamento,
  varianteDoAlerta,
  vehicleTypeLabel,
} = await import('../cadmicro-format.ts')

describe('equipamento: título, apelido e resumo', () => {
  const honda = { brandName: 'Honda', modelName: 'Biz 125', displayName: '' }

  test('o título é marca + modelo', () => {
    assert.equal(tituloDoEquipamento(honda), 'Honda Biz 125')
    assert.equal(tituloDoEquipamento({ ...honda, modelName: ' ' }), 'Honda')
    assert.equal(tituloDoEquipamento({ ...honda, brandName: '' }), 'Biz 125')
    assert.equal(
      tituloDoEquipamento({ brandName: '', modelName: '' }),
      'Equipamento'
    )
  })

  test('o apelido vira subtítulo só se existir e for diferente do título', () => {
    assert.equal(apelidoDoEquipamento(honda), null)
    assert.equal(
      apelidoDoEquipamento({ ...honda, displayName: 'Minha moto' }),
      'Minha moto'
    )
    assert.equal(
      apelidoDoEquipamento({ ...honda, displayName: 'honda biz 125' }),
      null
    )
    assert.equal(apelidoDoEquipamento({ ...honda, displayName: '   ' }), null)
  })

  test('o resumo da lista é "Marca Modelo · Nº de série"', () => {
    assert.equal(
      resumoDoEquipamento({ ...honda, serialNumber: '9C2JC30' }),
      'Honda Biz 125 · 9C2JC30'
    )
    assert.equal(
      resumoDoEquipamento({ ...honda, serialNumber: '' }),
      'Honda Biz 125'
    )
  })

  test('tipo do equipamento', () => {
    assert.equal(vehicleTypeLabel('bicicleta_eletrica'), 'Bicicleta elétrica')
    assert.equal(vehicleTypeLabel('autopropelido'), 'Autopropelido')
    assert.equal(vehicleTypeLabel('ciclomotor'), 'Ciclomotor')
    assert.equal(vehicleTypeLabel(null), NAO_INFORMADO)
  })

  test('texto ausente vira "Não informado"', () => {
    assert.equal(textoOuNaoInformado(''), NAO_INFORMADO)
    assert.equal(textoOuNaoInformado('  '), NAO_INFORMADO)
    assert.equal(textoOuNaoInformado(undefined), NAO_INFORMADO)
    assert.equal(textoOuNaoInformado(' Vermelho '), 'Vermelho')
  })
})

describe('telefone, e-mail e datas', () => {
  test('telHref só com dígitos e +', () => {
    assert.equal(telHref('(21) 98111-0001'), 'tel:21981110001')
    assert.equal(telHref('+55 21 98111-0001'), 'tel:+5521981110001')
  })

  test('telHref recusa telefone vazio ou curto demais', () => {
    for (const phone of ['', ' ', 'sem telefone', '123']) {
      assert.equal(telHref(phone), null, phone)
    }
  })

  test('telHref não deixa script ou texto extra entrar no link', () => {
    for (const phone of [
      'javascript:alert(1) 21981110001',
      '21981110001"><script>',
      '21 98111-0001 onclick=x',
    ]) {
      assert.match(telHref(phone) ?? '', /^tel:\+?\d+$/, phone)
    }
  })

  test('mailHref só para e-mail com cara de e-mail', () => {
    assert.equal(mailHref('ana@exemplo.test'), 'mailto:ana@exemplo.test')
    for (const email of ['', 'sem-arroba', 'a@b', '<x>@y.z', 'a b@c.d']) {
      assert.equal(mailHref(email), null, email)
    }
  })

  test('formatarData em dd/mm/aaaa, no fuso de Brasília', () => {
    assert.equal(formatarData('2026-03-01T12:00:00Z'), '01/03/2026')
    // 02h UTC ainda é o dia anterior em Brasília
    assert.equal(formatarData('2026-03-02T02:00:00Z'), '01/03/2026')
  })

  test('formatarData com valor ausente ou inválido', () => {
    assert.equal(formatarData(''), NAO_INFORMADO)
    assert.equal(formatarData('ontem'), NAO_INFORMADO)
  })

  test('contagem de resultados', () => {
    assert.equal(contagemDeResultados(0), '0 resultados.')
    assert.equal(contagemDeResultados(1), '1 resultado.')
  })
})

describe('alerta de nº de série duplicado: sempre um indício, nunca uma prova', () => {
  const high = { level: 'high' as const, activeRecords: 2 }
  const medium = { level: 'medium' as const, activeRecords: 2 }

  test('high: mais de um proprietário, com as três hipóteses e o aviso de indício', () => {
    const texto = textoDoAlertaDaSerie(high, false)
    assert.ok(texto)
    assert.match(texto.title, /mais de um proprietário/)
    assert.match(texto.description, /furto/)
    assert.match(texto.description, /revenda sem baixa/)
    assert.match(texto.description, /erro de digitação/)
    assert.match(texto.description, /indício/)
    assert.match(texto.description, /não prova de furto/)
  })

  test('medium: marcas diferentes, pode ser coincidência entre fabricantes', () => {
    const texto = textoDoAlertaDaSerie(medium, false)
    assert.ok(texto)
    assert.match(texto.title, /marcas diferentes/)
    assert.match(texto.description, /coincidência entre fabricantes/)
    assert.match(texto.description, /Confira marca e modelo/)
    assert.match(texto.description, /não prova de furto/)
  })

  test('info: duplicidade do próprio dono, ou histórico com outro proprietário', () => {
    const proprio = textoDoAlertaDaSerie(
      { level: 'info', activeRecords: 2 },
      false
    )
    assert.match(proprio?.title ?? '', /próprio dono/)

    const historico = textoDoAlertaDaSerie(
      { level: 'info', activeRecords: 1 },
      true
    )
    assert.match(historico?.title ?? '', /outro proprietário/)
    assert.match(historico?.description ?? '', /histórico/)
  })

  test('none: sem alerta', () => {
    assert.equal(
      textoDoAlertaDaSerie({ level: 'none', activeRecords: 1 }, false),
      null
    )
  })

  test('nenhum texto afirma que houve furto', () => {
    for (const alert of [
      high,
      medium,
      { level: 'info' as const, activeRecords: 2 },
    ]) {
      const texto = textoDoAlertaDaSerie(alert, true)
      const todo = `${texto?.title} ${texto?.description}`
      assert.doesNotMatch(todo, /(foi|é|está) furtad|roubad|ladr|criminos/i)
    }
  })

  test('aviso de nº de série pouco confiável', () => {
    assert.match(AVISO_POUCO_CONFIAVEL, /pouco confiável/)
  })

  test('variante visual e selo por nível', () => {
    assert.equal(varianteDoAlerta('high'), 'destructive')
    assert.equal(varianteDoAlerta('medium'), 'warning')
    assert.equal(varianteDoAlerta('info'), 'info')
    assert.equal(varianteDoAlerta('none'), 'default')
    assert.ok(rotuloDoSeloDeAlerta('high'))
    assert.ok(rotuloDoSeloDeAlerta('medium'))
    assert.ok(rotuloDoSeloDeAlerta('info'))
    assert.equal(rotuloDoSeloDeAlerta('none'), null)
  })
})

describe('links', () => {
  const CPF = '52998224725'

  test('equipamento na tela do dono, com âncora', () => {
    assert.equal(
      hrefDoEquipamento(CPF, 'abc123'),
      `/cadmicro/${CPF}#veiculo-abc123`
    )
    assert.equal(
      hrefDoEquipamento('529.982.247-25', 'abc123'),
      `/cadmicro/${CPF}#veiculo-abc123`
    )
    assert.equal(idDoEquipamento('abc123'), 'veiculo-abc123')
  })

  test('sem CPF do dono ou sem id, não há link', () => {
    assert.equal(hrefDoEquipamento('', 'abc123'), null)
    assert.equal(hrefDoEquipamento('123', 'abc123'), null)
    assert.equal(hrefDoEquipamento(CPF, ''), null)
  })

  test('o id do equipamento nunca quebra a âncora nem o caminho', () => {
    const href = hrefDoEquipamento(CPF, 'a b#c/d?e')
    assert.ok(href)
    assert.doesNotMatch(href.split('#')[1], /[\s#/?]/)
    assert.equal(idDoEquipamento('a b#c/d?e'), href.split('#')[1])
  })

  test('busca por série a partir do detalhe', () => {
    assert.equal(
      hrefDaBuscaPorSerie('AB-123 XYZ'),
      '/cadmicro?modo=serie&serie=AB-123%20XYZ'
    )
  })
})

describe('mensagens de erro da consulta, em português', () => {
  test('sem status é falha de rede', () => {
    assert.equal(mensagemDeErroDaConsulta(null), MENSAGEM_SEM_CONEXAO)
  })

  test('401 e 403 têm texto próprio, mesmo que o corpo venha em inglês', () => {
    assert.equal(
      mensagemDeErroDaConsulta(401, 'Unauthorized'),
      'Sessão expirada. Entre novamente.'
    )
    assert.equal(
      mensagemDeErroDaConsulta(403, 'Forbidden'),
      'Você não tem permissão para consultar o CadMicro.'
    )
  })

  test('nos demais vale a mensagem do BFF, ou a genérica', () => {
    assert.equal(
      mensagemDeErroDaConsulta(
        404,
        'Pessoa não encontrada ou sem equipamento.'
      ),
      'Pessoa não encontrada ou sem equipamento.'
    )
    assert.equal(
      mensagemDeErroDaConsulta(500, undefined),
      MENSAGEM_ERRO_GENERICO
    )
    assert.equal(mensagemDeErroDaConsulta(502, ''), MENSAGEM_ERRO_GENERICO)
    assert.equal(
      mensagemDeErroDaConsulta(502, { x: 1 }),
      MENSAGEM_ERRO_GENERICO
    )
    assert.equal(
      mensagemDeErroDaConsulta(502, 'x'.repeat(500)),
      MENSAGEM_ERRO_GENERICO
    )
  })
})
