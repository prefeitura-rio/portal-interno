'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  getCadmicroErrorMessage,
  getCadmicroErrorStatus,
  useCadmicroSerie,
} from '@/hooks/use-cadmicro'
import {
  apelidoDoEquipamento,
  formatarData,
  hrefDoEquipamento,
  nomeDoContato,
  pluralizar,
  textoOuNaoInformado,
  tituloDoEquipamento,
  vehicleTypeLabel,
} from '@/lib/cadmicro-format'
import type {
  CadmicroRegistroAnterior,
  CadmicroRegistroSerie,
} from '@/types/cadmicro'
import { ChevronDown, History } from 'lucide-react'
import Link from 'next/link'
import { AlertaSerie } from './alerta-serie'
import { CpfTexto, TelefoneLink } from './contato-info'
import { ConsultaSkeleton, ErroDaConsulta, SemResultado } from './estados'

/**
 * Resultado da busca por nº de série: alerta de duplicidade no topo, um card
 * por cadastro ativo e o histórico de registros excluídos, recolhido.
 */
export function ResultadoSerie({ serie }: { serie: string }) {
  const { data, isLoading, error, refetch, isFetching } =
    useCadmicroSerie(serie)

  if (isLoading) return <ConsultaSkeleton />

  if (error) {
    const status = getCadmicroErrorStatus(error)
    return (
      <ErroDaConsulta
        message={getCadmicroErrorMessage(error)}
        onTentarDeNovo={
          (status === null || status >= 500) && !isFetching
            ? () => refetch()
            : undefined
        }
      />
    )
  }

  if (!data) return null

  const semAtivos = data.records.length === 0
  const semHistorico = data.previousRecords.length === 0

  if (semAtivos && semHistorico) {
    return (
      <div className="space-y-3" role="status">
        <SemResultado>Nenhum cadastro com este número de série.</SemResultado>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AlertaSerie alert={data.alert} temHistorico={!semHistorico} />

      <p className="text-sm text-muted-foreground" role="status">
        {semAtivos
          ? 'Nenhum cadastro ativo com este número de série.'
          : `${pluralizar(data.records.length, 'cadastro ativo', 'cadastros ativos')}.`}
      </p>

      {data.truncated && (
        <p className="text-sm text-muted-foreground">
          Há mais cadastros com este número do que os mostrados aqui.
        </p>
      )}

      <ul className="space-y-3">
        {data.records.map(record => (
          <li key={record.vehicleId}>
            <RegistroCard record={record} />
          </li>
        ))}
      </ul>

      {!semHistorico && <Historico registros={data.previousRecords} />}
    </div>
  )
}

function RegistroCard({ record }: { record: CadmicroRegistroSerie }) {
  const apelido = apelidoDoEquipamento(record)
  const href = hrefDoEquipamento(record.owner.cpf, record.vehicleId)

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="break-words text-lg">
          {tituloDoEquipamento(record)}
        </CardTitle>
        {apelido && (
          <p className="break-words text-sm text-muted-foreground">{apelido}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <Dado rotulo="Tipo" valor={vehicleTypeLabel(record.vehicleType)} />
          <Dado
            rotulo="Nº de série"
            valor={textoOuNaoInformado(record.serialNumber)}
          />
          <Dado
            rotulo="Nº de registro CadMicro"
            valor={textoOuNaoInformado(record.registrationNumber)}
          />
          <div className="min-w-0">
            <dt className="text-muted-foreground">Cadastrado em</dt>
            <dd className="flex flex-wrap items-center gap-2 font-medium">
              {formatarData(record.createdAt)}
              {record.firstRegistered && (
                <Badge variant="secondary">Cadastro mais antigo</Badge>
              )}
            </dd>
          </div>
          <Dado rotulo="Condutores" valor={String(record.conductorsCount)} />
        </dl>

        <div className="space-y-1 rounded-md border p-3 text-sm">
          <p className="text-muted-foreground">Proprietário</p>
          <p className="break-words font-medium">
            {nomeDoContato(record.owner)}
          </p>
          <p>
            <span className="text-muted-foreground">CPF </span>
            <CpfTexto cpf={record.owner.cpf} />
          </p>
          <div>
            <span className="text-muted-foreground">Telefone </span>
            <TelefoneLink phone={record.owner.phone} />
          </div>
        </div>

        {href && (
          <Button asChild className="h-11 w-full">
            <Link href={href}>Ver mais</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Historico({ registros }: { registros: CadmicroRegistroAnterior[] }) {
  return (
    <Collapsible className="rounded-lg border">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="group h-11 w-full justify-between px-4"
        >
          <span className="flex items-center gap-2">
            <History className="size-4" aria-hidden />
            Histórico (registros excluídos) ({registros.length})
          </span>
          <ChevronDown
            className="size-4 transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="space-y-3 border-t p-4">
          {registros.map((registro, index) => (
            <li
              key={`${registro.owner.cpf}-${registro.createdAt}-${index}`}
              className="space-y-1 text-sm"
            >
              <p className="break-words font-medium">
                {tituloDoEquipamento(registro)}
              </p>
              <p>
                <span className="text-muted-foreground">Dono anterior </span>
                {nomeDoContato(registro.owner)}
              </p>
              <p>
                <span className="text-muted-foreground">CPF </span>
                <CpfTexto cpf={registro.owner.cpf} />
              </p>
              <p>
                <span className="text-muted-foreground">Cadastrado em </span>
                {formatarData(registro.createdAt)}
              </p>
              <p>
                <span className="text-muted-foreground">Excluído em </span>
                {formatarData(registro.deletedAt)}
              </p>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="break-words font-medium">{valor}</dd>
    </div>
  )
}
