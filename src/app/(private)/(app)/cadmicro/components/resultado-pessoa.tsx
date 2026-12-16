'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  getCadmicroErrorMessage,
  getCadmicroErrorStatus,
  useCadmicroPessoa,
} from '@/hooks/use-cadmicro'
import {
  CADMICRO_ROLE_LABELS,
  contagemDeResultados,
  nomeDoContato,
  resumoDoEquipamento,
} from '@/lib/cadmicro-format'
import {
  CADMICRO_VINCULO_LABELS,
  type CadmicroVinculo,
  filterByVinculo,
} from '@/lib/cadmicro-params'
import { formatCPF } from '@/lib/cpf-validator'
import type { CadmicroVeiculo } from '@/types/cadmicro'
import Link from 'next/link'
import { ConsultaSkeleton, ErroDaConsulta, SemResultado } from './estados'

interface ResultadoPessoaProps {
  cpf: string
  vinculo: CadmicroVinculo
  onLimparFiltro: () => void
}

/**
 * Resultado da busca por CPF: 0 ou 1 pessoa. No celular, um card; a partir de
 * `md`, a mesma informação numa tabela. O filtro de vínculo restringe os
 * equipamentos mostrados aqui; o detalhe mostra todos.
 */
export function ResultadoPessoa({
  cpf,
  vinculo,
  onLimparFiltro,
}: ResultadoPessoaProps) {
  const { data, isLoading, error, refetch, isFetching } = useCadmicroPessoa(cpf)

  if (isLoading) return <ConsultaSkeleton />

  if (error) {
    const status = getCadmicroErrorStatus(error)
    const message = getCadmicroErrorMessage(error)
    if (status === 404) {
      return (
        <div className="space-y-3" role="status">
          <p className="text-sm text-muted-foreground">
            {contagemDeResultados(0)}
          </p>
          <SemResultado>{message}</SemResultado>
        </div>
      )
    }
    const repetivel = status === null || status >= 500
    return (
      <ErroDaConsulta
        message={message}
        onTentarDeNovo={repetivel && !isFetching ? () => refetch() : undefined}
      />
    )
  }

  if (!data) return null

  const vehicles = filterByVinculo(data.vehicles, vinculo)

  if (vehicles.length === 0) {
    return (
      <div className="space-y-3" role="status">
        <p className="text-sm text-muted-foreground">
          {contagemDeResultados(0)}
        </p>
        <SemResultado>
          {vinculo === 'todos'
            ? 'Pessoa sem equipamentos cadastrados.'
            : `Nenhum equipamento com o vínculo "${CADMICRO_VINCULO_LABELS[vinculo]}" para este CPF.`}
        </SemResultado>
        {vinculo !== 'todos' && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full sm:w-auto"
            onClick={onLimparFiltro}
          >
            Limpar filtro
          </Button>
        )}
      </div>
    )
  }

  const nome = nomeDoContato(data.person)
  const detalhe = `/cadmicro/${data.person.cpf || cpf}`

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" role="status">
        {contagemDeResultados(1)}
      </p>

      {/* Celular: card */}
      <Card className="md:hidden">
        <CardContent className="space-y-3">
          <div className="min-w-0">
            <p className="break-words text-lg font-semibold">{nome}</p>
            <p className="text-sm text-muted-foreground">
              CPF {formatCPF(data.person.cpf || cpf)}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">Equipamentos</p>
            <EquipamentosLista vehicles={vehicles} />
          </div>
          <Button asChild className="h-11 w-full">
            <Link href={detalhe}>Ver mais</Link>
          </Button>
        </CardContent>
      </Card>

      {/* Telas largas: tabela */}
      <div className="hidden rounded-md border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>CPF</TableHead>
              <TableHead>Equipamentos</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">{nome}</TableCell>
              <TableCell>{formatCPF(data.person.cpf || cpf)}</TableCell>
              <TableCell>
                <EquipamentosLista vehicles={vehicles} />
              </TableCell>
              <TableCell className="text-right">
                <Button asChild variant="outline">
                  <Link href={detalhe}>Ver mais</Link>
                </Button>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function EquipamentosLista({ vehicles }: { vehicles: CadmicroVeiculo[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {vehicles.map(vehicle => (
        <li key={vehicle.id} className="break-words">
          {resumoDoEquipamento(vehicle)}{' '}
          <span className="text-muted-foreground">
            ({CADMICRO_ROLE_LABELS[vehicle.role].toLowerCase()})
          </span>
        </li>
      ))}
    </ul>
  )
}
