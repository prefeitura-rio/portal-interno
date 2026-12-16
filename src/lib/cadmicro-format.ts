/**
 * CadMicro: textos e formatação da tela da fiscalização. Módulo puro, só
 * texto: sem React, sem rede.
 */
import type {
  CadmicroAlertLevel,
  CadmicroAlertaSerie,
  CadmicroContato,
  CadmicroRole,
  CadmicroVehicleType,
} from '@/types/cadmicro'

export const NAO_INFORMADO = 'Não informado'

/** Texto do BFF (404) quando a pessoa não tem equipamento ativo. */
export const MENSAGEM_PESSOA_NAO_ENCONTRADA =
  'Pessoa não encontrada ou sem equipamento.'

export const CADMICRO_VEHICLE_TYPE_LABELS: Readonly<
  Record<CadmicroVehicleType, string>
> = {
  bicicleta_eletrica: 'Bicicleta elétrica',
  autopropelido: 'Autopropelido',
  ciclomotor: 'Ciclomotor',
}

export const CADMICRO_ROLE_LABELS: Readonly<Record<CadmicroRole, string>> = {
  owner: 'Proprietário',
  conductor: 'Condutor',
}

export function textoOuNaoInformado(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  return text || NAO_INFORMADO
}

export function vehicleTypeLabel(type: CadmicroVehicleType | null): string {
  return type ? CADMICRO_VEHICLE_TYPE_LABELS[type] : NAO_INFORMADO
}

/** "Marca Modelo"; só um deles se o outro faltar; "Equipamento" se faltarem os dois. */
export function tituloDoEquipamento(vehicle: {
  brandName: string
  modelName: string
}): string {
  const title = [vehicle.brandName, vehicle.modelName]
    .map(part => part.trim())
    .filter(Boolean)
    .join(' ')
  return title || 'Equipamento'
}

/** O apelido vira subtítulo só se existir e for diferente do título. */
export function apelidoDoEquipamento(vehicle: {
  displayName: string
  brandName: string
  modelName: string
}): string | null {
  const nickname = vehicle.displayName.trim()
  if (!nickname) return null
  return nickname.toLowerCase() === tituloDoEquipamento(vehicle).toLowerCase()
    ? null
    : nickname
}

/** Linha da lista: "Marca Modelo · Nº de série". */
export function resumoDoEquipamento(vehicle: {
  brandName: string
  modelName: string
  serialNumber: string
}): string {
  const serial = vehicle.serialNumber.trim()
  return serial
    ? `${tituloDoEquipamento(vehicle)} · ${serial}`
    : tituloDoEquipamento(vehicle)
}

/** Link `tel:` só com dígitos e `+`; `null` se não houver telefone utilizável. */
export function telHref(phone: string): string | null {
  const dialable = phone.replace(/[^\d+]/g, '')
  return dialable.replace(/\D/g, '').length >= 8 ? `tel:${dialable}` : null
}

export function mailHref(email: string): string | null {
  const trimmed = email.trim()
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(trimmed)
    ? `mailto:${trimmed}`
    : null
}

/** Data ISO como dd/mm/aaaa (fuso de Brasília), ou "Não informado". */
export function formatarData(value: string): string {
  if (!value) return NAO_INFORMADO
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return NAO_INFORMADO
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function nomeDoContato(contact: CadmicroContato): string {
  return textoOuNaoInformado(contact.name)
}

export function pluralizar(
  count: number,
  singular: string,
  plural: string
): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** "N resultado(s)." da busca por CPF (0 ou 1 pessoa). */
export function contagemDeResultados(count: number): string {
  return `${pluralizar(count, 'resultado', 'resultados')}.`
}

export interface TextoDoAlerta {
  title: string
  description: string
}

const INDICIO =
  'É um indício a conferir com os documentos do equipamento, não prova de furto.'

/**
 * Texto do alerta de nº de série duplicado na busca por série. Sempre um
 * indício a conferir, nunca uma acusação: revenda sem baixa do cadastro
 * anterior e erro de digitação parecem iguais a um furto.
 */
export function textoDoAlertaDaSerie(
  alert: Pick<CadmicroAlertaSerie, 'level' | 'activeRecords'>,
  hasPreviousRecords: boolean
): TextoDoAlerta | null {
  switch (alert.level) {
    case 'high':
      return {
        title: 'Este nº de série está cadastrado por mais de um proprietário.',
        description: `Pode ser furto, revenda sem baixa do cadastro anterior ou erro de digitação. ${INDICIO}`,
      }
    case 'medium':
      return {
        title: 'Mesmo número de série em marcas diferentes.',
        description: `Pode ser coincidência entre fabricantes. Confira marca e modelo no equipamento. ${INDICIO}`,
      }
    case 'info':
      return alert.activeRecords >= 2
        ? {
            title: 'Duplicidade do próprio dono.',
            description:
              'O mesmo proprietário cadastrou este nº de série mais de uma vez.',
          }
        : {
            title: hasPreviousRecords
              ? 'Histórico com outro proprietário.'
              : 'Há registro anterior deste nº de série.',
            description:
              'Existe um cadastro excluído deste número em nome de outra pessoa. Veja o histórico abaixo.',
          }
    default:
      return null
  }
}

export const AVISO_POUCO_CONFIAVEL =
  'Nº de série pouco confiável: tem um caractere repetido ou muitos cadastros. Pode não identificar um equipamento específico.'

/** Texto curto do selo de alerta no detalhe do equipamento; `null` se `none`. */
export function rotuloDoSeloDeAlerta(level: CadmicroAlertLevel): string | null {
  switch (level) {
    case 'high':
      return 'Nº de série duplicado'
    case 'medium':
      return 'Nº de série em marcas diferentes'
    case 'info':
      return 'Nº de série com histórico'
    default:
      return null
  }
}

/** Variante visual do alerta e do selo, por nível. */
export function varianteDoAlerta(
  level: CadmicroAlertLevel
): 'destructive' | 'warning' | 'info' | 'default' {
  switch (level) {
    case 'high':
      return 'destructive'
    case 'medium':
      return 'warning'
    case 'info':
      return 'info'
    default:
      return 'default'
  }
}

/** Link para o equipamento na tela do dono. `null` se faltar o CPF do dono. */
export function hrefDoEquipamento(
  ownerCpf: string,
  vehicleId: string
): string | null {
  const cpf = ownerCpf.replace(/\D/g, '')
  if (cpf.length !== 11 || !vehicleId) return null
  return `/cadmicro/${cpf}#veiculo-${encodeURIComponent(vehicleId)}`
}

/** Id do elemento âncora do equipamento no detalhe. */
export function idDoEquipamento(vehicleId: string): string {
  return `veiculo-${encodeURIComponent(vehicleId)}`
}

/** Link da busca por série a partir do detalhe. */
export function hrefDaBuscaPorSerie(serialNumber: string): string {
  return `/cadmicro?modo=serie&serie=${encodeURIComponent(serialNumber)}`
}

/** Link do detalhe da pessoa para a busca por CPF. */
export function hrefDaBuscaPorCpf(cpf: string): string {
  return `/cadmicro?modo=cpf&cpf=${encodeURIComponent(cpf)}`
}

export const MENSAGEM_SEM_CONEXAO =
  'Sem conexão. Verifique a internet e tente de novo.'
export const MENSAGEM_ERRO_GENERICO =
  'Não foi possível consultar o cadastro. Tente de novo em instantes.'

/**
 * Mensagem de erro da consulta, em português, para a tela. `status` é `null`
 * quando a requisição nem chegou ao servidor (rede). O 401 e o 403 podem vir do
 * middleware em inglês, por isso têm texto próprio; nos demais vale a mensagem
 * do BFF (já em português), se houver.
 */
export function mensagemDeErroDaConsulta(
  status: number | null,
  bodyError?: unknown
): string {
  if (status === null) return MENSAGEM_SEM_CONEXAO
  if (status === 401) return 'Sessão expirada. Entre novamente.'
  if (status === 403) return 'Você não tem permissão para consultar o CadMicro.'
  const fromBff = typeof bodyError === 'string' ? bodyError.trim() : ''
  return fromBff && fromBff.length <= 200 ? fromBff : MENSAGEM_ERRO_GENERICO
}
