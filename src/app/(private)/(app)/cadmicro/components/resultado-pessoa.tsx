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
  MENSAGEM_PESSOA_NAO_ENCONTRADA,
  contagemDeResultados,
  nomeDoContato,
  resumoDoEquipamento,
} from '@/lib/cadmicro-format'
import { formatCPF } from '@/lib/cpf-validator'
import type { CadmicroVeiculo } from '@/types/cadmicro'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { ConsultaSkeleton, ErroDaConsulta, SemResultado } from './estados'

interface ResultadoPessoaProps {
  cpf: string
}

/**
 * Resultado da busca por CPF: 0 ou 1 pessoa. No celular, um card; a partir de
 * `md`, a mesma informação numa tabela. Cada equipamento mostra o vínculo
 * (proprietário ou condutor).
 */
export function ResultadoPessoa({ cpf }: ResultadoPessoaProps) {
  const { data, isLoading, error, refetch, isFetching } = useCadmicroPessoa(cpf)

  if (isLoading) return <ConsultaSkeleton />

  if (error) {
    const status = getCadmicroErrorStatus(error)
    const message = getCadmicroErrorMessage(error)
    const repetivel = status === null || status >= 500
    return (
      <ErroDaConsulta
        message={message}
        onTentarDeNovo={repetivel && !isFetching ? () => refetch() : undefined}
      />
    )
  }

  if (data === undefined) return null

  // 404 do BFF: o CPF não tem equipamento ativo (resposta válida, em cache)
  if (data === null) {
    return (
      <div className="space-y-3" role="status">
        <p className="text-sm text-muted-foreground">
          {contagemDeResultados(0)}
        </p>
        <SemResultado>{MENSAGEM_PESSOA_NAO_ENCONTRADA}</SemResultado>
      </div>
    )
  }

  const vehicles = data.vehicles

  if (vehicles.length === 0) {
    return (
      <div className="space-y-3" role="status">
        <p className="text-sm text-muted-foreground">
          {contagemDeResultados(0)}
        </p>
        <SemResultado>Pessoa sem equipamentos cadastrados.</SemResultado>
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
      <Card className="rounded-xl border-border bg-muted/50 md:hidden">
        <CardContent className="space-y-3">
          <Link
            href={detalhe}
            className="flex items-start justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="break-words text-lg font-semibold">{nome}</p>
              <p className="text-sm text-muted-foreground">
                CPF {formatCPF(data.person.cpf || cpf)}
              </p>
            </div>
            <ChevronRight
              className="mt-1 size-5 shrink-0 text-muted-foreground"
              aria-hidden
            />
          </Link>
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
      <div className="hidden rounded-xl border border-border bg-muted/50 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-6">Nome</TableHead>
              <TableHead className="px-6">CPF</TableHead>
              <TableHead className="px-6">Equipamentos</TableHead>
              <TableHead className="px-6 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="px-6 font-medium">{nome}</TableCell>
              <TableCell className="px-6">
                {formatCPF(data.person.cpf || cpf)}
              </TableCell>
              <TableCell className="px-6">
                <EquipamentosLista vehicles={vehicles} />
              </TableCell>
              <TableCell className="px-6 text-right">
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
