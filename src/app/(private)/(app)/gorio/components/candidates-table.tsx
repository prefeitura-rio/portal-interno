'use client'

import {
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  type PaginationState,
  type SortingState,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Cake,
  Calendar,
  CheckCircle,
  Clock,
  FileDown,
  GraduationCap,
  Hash,
  Languages,
  Mail,
  MapPin,
  Phone,
  Route,
  Text,
  User,
  UserPlus,
  XCircle,
} from 'lucide-react'
import * as React from 'react'

import { CandidaturaActionsDropdown } from '@/app/(private)/(app)/gorio/components/candidatura-actions-dropdown'
import { EtapaSelector } from '@/app/(private)/(app)/gorio/components/etapa-selector'
import { HabilidadesCompetenciasItem } from '@/app/(private)/(app)/gorio/components/habilidades-competencias'
import type { InformacaoComplementar } from '@/app/(private)/(app)/gorio/empregabilidade/components/informacoes-complementares-creator'
import { NewCandidateDialog } from '@/app/(private)/(app)/gorio/empregabilidade/components/new-candidate-dialog'
import { ContactValue } from '@/components/contact-value'
import { DataTable } from '@/components/data-table/data-table'
import {
  DataTableActionBar,
  DataTableActionBarAction,
  DataTableActionBarSelection,
} from '@/components/data-table/data-table-action-bar'
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header'
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar'
import { RankingIcon } from '@/components/icons/ranking-icon'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ExpandableText } from '@/components/ui/expandable-text'
import { Label } from '@/components/ui/label'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { useHeimdallUserContext } from '@/contexts/heimdall-user-context'
import {
  type Candidato,
  type CandidatoStatus,
  type CurriculoSnapshot,
  useCandidatos,
} from '@/hooks/use-candidatos'
import { useDebouncedCallback } from '@/hooks/use-debounced-callback'
import { calcAgeFromBirthDate, formatAgeLabel } from '@/lib/calc-age'
import {
  buscarTodasAsCandidaturas,
  paginaDeCandidaturas,
} from '@/lib/exportacao-candidaturas'
import {
  COLUNA_PONTUACAO,
  ORDENACAO_LOCAL_POR_DATA,
  type OrdenacaoCandidatos,
  colunasVisiveisPara,
  formatarNota,
  lerOrdenacao,
  ordenacaoAoOrdenarColuna,
  ordenacaoLocalPara,
} from '@/lib/ordenacao-candidatos'
import { parametrosDaListaDeCandidatos } from '@/lib/parametros-candidaturas'
import {
  type VagaStatus,
  origemCandidaturaLabel,
} from '@/lib/status-config/empregabilidade'
import { toast } from 'sonner'
import * as XLSX from 'xlsx'
import {
  FILTRO_VAZIO,
  type FiltroCandidatos,
  type OpcaoEtapa,
  filtrosDaListaDeCandidatos,
  opcoesDeEtapa,
} from './filtro-candidatos/filtro-candidatos'
import {
  BotaoFiltro,
  FiltroCandidatosDialog,
  FiltrosAplicados,
} from './filtro-candidatos/filtro-candidatos-dialog'

interface CandidatesTableProps {
  empregabilidadeId: string
  empregabilidadeTitle?: string
  informacoesComplementares?: InformacaoComplementar[]
  /** Título exibido acima dos cards (ex: "Candidaturas na vaga"). Quando definido, mostra também os botões Adicionar candidato e Exportar XLSX. */
  headerTitle?: string
  /** Chamado ao clicar em "Adicionar candidato" (ex: abre o dialog na página). Só mostra o botão se este callback for passado. */
  onAddCandidateClick?: () => void
  /** Status atual da vaga para controlar disponibilidade do botão de adicionar candidato. */
  vagaStatus?: VagaStatus
}

const STATUS_LABELS: Record<CandidatoStatus, string> = {
  approved: 'Aprovado',
  pending: 'Pendente',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
}

/** Label for display: when status is cancelled, show "Vaga congelada" or "Vaga encerrada" based on statusBackend */
function getStatusDisplayLabel(candidato: {
  status: CandidatoStatus
  statusBackend?: string
}): string {
  if (candidato.status === 'cancelled' && candidato.statusBackend) {
    if (candidato.statusBackend === 'vaga_congelada') return 'Vaga congelada'
    if (candidato.statusBackend === 'vaga_descontinuada')
      return 'Vaga encerrada'
  }
  return STATUS_LABELS[candidato.status] ?? candidato.status
}

/**
 * Gera headers e dados de currículo expandido em colunas numeradas.
 * Cada registro do currículo (formação, experiência, etc.) vira uma coluna separada.
 */
function buildExpandedCurriculumColumns(candidatos: Candidato[]) {
  // Determinar quantas colunas precisamos de cada tipo
  let maxFormacoes = 0
  let maxExperiencias = 0
  let maxIdiomas = 0
  let maxCursosComplementares = 0
  let maxConquistas = 0

  for (const c of candidatos) {
    const curriculo = c.curriculo_snapshot
    if (!curriculo) continue

    maxFormacoes = Math.max(maxFormacoes, curriculo.formacoes?.length ?? 0)
    maxExperiencias = Math.max(
      maxExperiencias,
      curriculo.experiencias?.length ?? 0
    )
    maxIdiomas = Math.max(maxIdiomas, curriculo.idiomas?.length ?? 0)
    maxCursosComplementares = Math.max(
      maxCursosComplementares,
      curriculo.cursos_complementares?.length ?? 0
    )
    maxConquistas = Math.max(maxConquistas, curriculo.conquistas?.length ?? 0)
  }

  const headers: string[] = []

  // Criar headers para formações
  for (let i = 1; i <= maxFormacoes; i++) {
    headers.push(`Formação ${i}`)
  }

  // Criar headers para experiências
  for (let i = 1; i <= maxExperiencias; i++) {
    headers.push(`Experiência ${i}`)
  }

  // Criar headers para idiomas
  for (let i = 1; i <= maxIdiomas; i++) {
    headers.push(`Idioma ${i}`)
  }

  // Criar headers para cursos complementares
  for (let i = 1; i <= maxCursosComplementares; i++) {
    headers.push(`Curso Complementar ${i}`)
  }

  // Criar headers para conquistas
  for (let i = 1; i <= maxConquistas; i++) {
    headers.push(`Conquista ${i}`)
  }

  // Situação e interesses
  headers.push('Situação e Interesses')

  const dataExtractor = (candidato: Candidato): Record<string, string> => {
    const row: Record<string, string> = {}
    const curriculo = candidato.curriculo_snapshot

    if (!curriculo) {
      for (const header of headers) {
        row[header] = ''
      }
      return row
    }

    // Extrair formações
    const formacoes = curriculo.formacoes ?? []
    for (let i = 0; i < maxFormacoes; i++) {
      const f = formacoes[i]
      if (f) {
        row[`Formação ${i + 1}`] =
          `${f.nome_curso ?? '—'} | ${f.nome_instituicao ?? '—'} (${f.escolaridade?.descricao ?? ''}${f.status ? `, ${f.status}` : ''}${f.ano_conclusao ? `, ${f.ano_conclusao}` : ''})`
      } else {
        row[`Formação ${i + 1}`] = ''
      }
    }

    // Extrair experiências
    const experiencias = curriculo.experiencias ?? []
    for (let i = 0; i < maxExperiencias; i++) {
      const e = experiencias[i]
      if (e) {
        row[`Experiência ${i + 1}`] =
          `${e.cargo ?? '—'} na ${e.empresa ?? '—'}${e.eh_trabalho_atual ? ' (atual)' : ''}${e.tempo_experiencia_meses != null ? ` - ${e.tempo_experiencia_meses} meses` : ''}`
      } else {
        row[`Experiência ${i + 1}`] = ''
      }
    }

    // Extrair idiomas
    const idiomas = curriculo.idiomas ?? []
    for (let i = 0; i < maxIdiomas; i++) {
      const id = idiomas[i]
      if (id) {
        row[`Idioma ${i + 1}`] =
          `${id.idioma?.descricao ?? '—'}: ${id.nivel?.descricao ?? '—'}`
      } else {
        row[`Idioma ${i + 1}`] = ''
      }
    }

    // Extrair cursos complementares
    const cursosComplementares = curriculo.cursos_complementares ?? []
    for (let i = 0; i < maxCursosComplementares; i++) {
      const c = cursosComplementares[i]
      if (c) {
        row[`Curso Complementar ${i + 1}`] =
          `${c.nome_curso ?? '—'}${c.nome_instituicao ? ` · ${c.nome_instituicao}` : ''}${c.ano_conclusao ? ` (${c.ano_conclusao})` : ''}`
      } else {
        row[`Curso Complementar ${i + 1}`] = ''
      }
    }

    // Extrair conquistas
    const conquistas = curriculo.conquistas ?? []
    for (let i = 0; i < maxConquistas; i++) {
      const q = conquistas[i]
      if (q) {
        row[`Conquista ${i + 1}`] =
          `${q.titulo ?? '—'}${q.tipo_conquista?.descricao ? ` (${q.tipo_conquista.descricao})` : ''}`
      } else {
        row[`Conquista ${i + 1}`] = ''
      }
    }

    // Situação e interesses
    const si = curriculo.situacao_interesses
    const situacaoInteresses = si
      ? [
          si.situacao?.descricao && `Situação: ${si.situacao.descricao}`,
          si.disponibilidade?.descricao &&
            `Disponibilidade: ${si.disponibilidade.descricao}`,
        ]
          .filter(Boolean)
          .join('; ') || ''
      : ''
    row['Situação e Interesses'] = situacaoInteresses

    return row
  }

  return { headers, dataExtractor }
}

export function CandidatesTable({
  empregabilidadeId,
  empregabilidadeTitle,
  informacoesComplementares = [],
  headerTitle,
  onAddCandidateClick,
  vagaStatus,
}: CandidatesTableProps) {
  const [sorting, setSorting] = React.useState<SortingState>(
    ORDENACAO_LOCAL_POR_DATA
  )
  // Ordem vinda da API (mais recentes ou pontuação da vaga).
  const [ordenacao, setOrdenacao] =
    React.useState<OrdenacaoCandidatos>('recentes')
  // Filtros avançados de candidatos, os mesmos do banco de currículos, mais
  // Status e Etapa, que só existem na lista da vaga.
  const [filtroCandidatos, setFiltroCandidatos] =
    React.useState<FiltroCandidatos>(FILTRO_VAZIO)
  const [filtrandoCandidatos, setFiltrandoCandidatos] = React.useState(false)
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  )
  const [columnVisibility, setColumnVisibility] = React.useState<
    Record<string, boolean>
  >({})
  const [pagination, setPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  })
  const [selectedCandidato, setSelectedCandidato] =
    React.useState<Candidato | null>(null)
  const [isSheetOpen, setIsSheetOpen] = React.useState(false)
  const [showNewCandidateDialog, setShowNewCandidateDialog] =
    React.useState(false)
  const [isAdvancingEtapa, setIsAdvancingEtapa] = React.useState(false)
  const [isExporting, setIsExporting] = React.useState(false)
  const [showRejectConfirm, setShowRejectConfirm] = React.useState(false)

  // Debounced search for API (filter while user types without hitting API every keystroke)
  const [searchForApi, setSearchForApi] = React.useState('')
  const debouncedSetSearch = useDebouncedCallback(
    (value: string) => setSearchForApi(value),
    300
  )
  React.useEffect(() => {
    const raw =
      (columnFilters.find(f => f.id === 'candidateName')?.value as string) ?? ''
    debouncedSetSearch(raw)
  }, [columnFilters, debouncedSetSearch])

  // Get user permissions
  const { canEditGoRio, canApproveCandidatura } = useHeimdallUserContext()

  const isAddCandidateDisabled =
    vagaStatus === 'publicado_expirado' ||
    vagaStatus === 'vaga_congelada' ||
    vagaStatus === 'vaga_descontinuada'

  // Filtros da API: status e etapa vêm do modal "Filtrar" (o status é mapeado
  // para o do backend na rota); a busca chega com debounce.
  const filters = React.useMemo(
    () => filtrosDaListaDeCandidatos(filtroCandidatos, searchForApi, ordenacao),
    [searchForApi, filtroCandidatos, ordenacao]
  )

  const mudarOrdenacao = React.useCallback((valor: string) => {
    const nova = lerOrdenacao(valor)
    setOrdenacao(nova)
    setSorting(ordenacaoLocalPara(nova))
    setPagination(prev => ({ ...prev, pageIndex: 0 }))
  }, [])

  const handleSortingChange = React.useCallback(
    (updater: SortingState | ((prev: SortingState) => SortingState)) => {
      const novo = typeof updater === 'function' ? updater(sorting) : updater
      setSorting(novo)
      const nova = ordenacaoAoOrdenarColuna(ordenacao, novo)
      if (nova !== ordenacao) {
        setOrdenacao(nova)
        setPagination(prev => ({ ...prev, pageIndex: 0 }))
      }
    },
    [sorting, ordenacao]
  )

  // Use the custom hook to fetch candidatos
  const {
    candidatos,
    summary,
    pagination: apiPagination,
    loading,
    error,
    updateCandidatoStatus,
    updateCandidatoEtapa,
    updateMultipleCandidatoStatuses,
    updateMultipleCandidatoEtapas,
    refetch,
  } = useCandidatos({
    empregabilidadeId,
    page: pagination.pageIndex + 1,
    perPage: pagination.pageSize,
    filters,
  })

  // Etapas da vaga para o filtro. Vêm junto dos candidatos; guarda as últimas
  // conhecidas para o filtro não perder as opções quando a busca não acha
  // ninguém. "Candidatura recebida" fica de fora: a API não filtra por ela.
  const etapasConhecidas = React.useRef<OpcaoEtapa[]>([])
  const etapasDaVaga = React.useMemo(() => {
    etapasConhecidas.current = opcoesDeEtapa(
      candidatos[0]?.vaga?.etapas,
      etapasConhecidas.current
    )
    return etapasConhecidas.current
  }, [candidatos])

  const handleConfirmCandidato = React.useCallback(
    async (candidato: Candidato) => {
      try {
        const updated = await updateCandidatoStatus(candidato.id, 'approved')
        if (updated) {
          setSelectedCandidato(prev =>
            prev ? { ...prev, status: 'approved' } : prev
          )
          toast.success('Candidato confirmado com sucesso!')
        }
      } catch (error) {
        console.error('Erro ao confirmar candidato:', error)
        toast.error('Erro ao confirmar candidato', {
          description:
            error instanceof Error ? error.message : 'Erro inesperado',
        })
      }
    },
    [updateCandidatoStatus]
  )

  const handleRejectCandidato = React.useCallback(
    async (candidato: Candidato) => {
      try {
        const updated = await updateCandidatoStatus(candidato.id, 'rejected')
        if (updated) {
          setSelectedCandidato(prev =>
            prev ? { ...prev, status: 'rejected' } : prev
          )
          toast.success('Candidato recusado!')
        }
      } catch (error) {
        console.error('Erro ao recusar candidato:', error)
        toast.error('Erro ao recusar candidato', {
          description:
            error instanceof Error ? error.message : 'Erro inesperado',
        })
      }
    },
    [updateCandidatoStatus]
  )

  const handleSetPendingCandidato = React.useCallback(
    async (candidato: Candidato) => {
      try {
        const updated = await updateCandidatoStatus(candidato.id, 'pending')
        if (updated) {
          setSelectedCandidato(prev =>
            prev ? { ...prev, status: 'pending' } : prev
          )
          toast.success('Candidato definido como pendente!')
        }
      } catch (error) {
        console.error('Erro ao definir candidato como pendente:', error)
        toast.error('Erro ao definir como pendente', {
          description:
            error instanceof Error ? error.message : 'Erro inesperado',
        })
      }
    },
    [updateCandidatoStatus]
  )

  const handleSetEtapa = React.useCallback(
    async (candidato: Candidato, idEtapa: string | null) => {
      try {
        await updateCandidatoEtapa(candidato.id, idEtapa)
        setSelectedCandidato(prev =>
          prev ? { ...prev, currentEtapaId: idEtapa ?? undefined } : prev
        )
        toast.success('Etapa atualizada com sucesso!')
      } catch (err) {
        console.error('Erro ao alterar etapa:', err)
        toast.error('Erro ao alterar etapa', {
          description: err instanceof Error ? err.message : 'Erro inesperado',
        })
      }
    },
    [updateCandidatoEtapa]
  )

  const handlePaginationChange = React.useCallback((updater: any) => {
    setPagination(prev => {
      const newPagination =
        typeof updater === 'function' ? updater(prev) : updater
      return newPagination
    })
  }, [])

  const handleRowClick = React.useCallback((candidato: Candidato) => {
    setSelectedCandidato(candidato)
    setIsSheetOpen(true)
  }, [])

  const columns = React.useMemo<ColumnDef<Candidato>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && 'indeterminate')
            }
            onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={value => row.toggleSelected(!!value)}
            aria-label="Select row"
          />
        ),
        size: 32,
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: 'candidateName',
        accessorKey: 'candidateName',
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Candidato" />
        ),
        cell: ({ cell }) => (
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">
              {cell.getValue<Candidato['candidateName']>()}
            </span>
          </div>
        ),
        meta: {
          label: 'Candidato',
          placeholder: 'Buscar candidato por nome, cpf ou email',
          variant: 'text',
          icon: User,
        },
        enableColumnFilter: true,
        size: 220,
        minSize: 160,
      },
      {
        // Nota total do candidato na vaga; a coluna só aparece no ranking
        // (colunasVisiveisPara).
        id: COLUNA_PONTUACAO,
        accessorKey: 'pontuacao',
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Pontuação" />
        ),
        cell: ({ cell }) => {
          const nota = cell.getValue<Candidato['pontuacao']>()
          return (
            <span className="font-medium tabular-nums">
              {nota == null ? '—' : formatarNota(nota)}
            </span>
          )
        },
        meta: { label: 'Pontuação' },
        enableSorting: false,
        enableHiding: false,
        enableColumnFilter: false,
        size: 100,
      },
      {
        id: 'cpf',
        accessorKey: 'cpf',
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="CPF" />
        ),
        cell: ({ cell }) => (
          <span className="font-mono text-sm">
            {cell.getValue<Candidato['cpf']>()}
          </span>
        ),
        meta: {
          label: 'CPF',
          placeholder: 'Buscar CPF...',
          variant: 'text',
          icon: Text,
        },
        enableColumnFilter: false,
        size: 130,
        maxSize: 150,
      },
      {
        id: 'etapa',
        accessorFn: (row): string => {
          const totalEtapas = 1 + (row.vaga?.etapas?.length ?? 0)
          if (row.currentEtapaId == null) {
            return `Candidatura recebida 1/${totalEtapas}`
          }
          const etapas = row.vaga?.etapas ?? []
          const index = etapas.findIndex(e => e.id === row.currentEtapaId)
          if (index < 0) return `—`
          const numeroEtapa = index + 2
          const titulo = etapas[index]?.titulo ?? `Etapa ${numeroEtapa}`
          return `${titulo} ${numeroEtapa}/${totalEtapas}`
        },
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Etapa" />
        ),
        cell: ({ row }) => {
          const totalEtapas = 1 + (row.original.vaga?.etapas?.length ?? 0)
          if (!row.original.vaga?.etapas?.length) {
            return <span className="text-muted-foreground">—</span>
          }
          if (row.original.currentEtapaId == null) {
            return (
              <span className="text-sm">
                Candidatura recebida 1/{totalEtapas}
              </span>
            )
          }
          const etapas = row.original.vaga.etapas
          const index = etapas.findIndex(
            e => e.id === row.original.currentEtapaId
          )
          if (index < 0) return <span className="text-muted-foreground">—</span>
          const numeroEtapa = index + 2
          const titulo = etapas[index]?.titulo ?? `Etapa ${numeroEtapa}`
          return (
            <span className="text-sm">
              {titulo} {numeroEtapa}/{totalEtapas}
            </span>
          )
        },
        enableColumnFilter: false,
        size: 200,
        minSize: 160,
      },
      {
        id: 'enrollmentDate',
        accessorKey: 'enrollmentDate',
        accessorFn: row => {
          const isoDate = new Date(row.enrollmentDate)
          const date = new Date(
            isoDate.getFullYear(),
            isoDate.getMonth(),
            isoDate.getDate()
          )
          return date.getTime()
        },
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Data de Inscrição" />
        ),
        cell: ({ cell }) => {
          const timestamp = cell.getValue<number>()
          const date = new Date(timestamp)
          return (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <span>{date.toLocaleDateString('pt-BR')}</span>
            </div>
          )
        },
        meta: {
          label: 'Data de Inscrição',
          variant: 'dateRange',
          icon: Calendar,
        },
        enableColumnFilter: false,
        size: 140,
      },
      {
        id: 'origem',
        accessorKey: 'origem',
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Origem" />
        ),
        cell: ({ row }) => (
          <span className="text-sm">
            {origemCandidaturaLabel(row.original.origem)}
          </span>
        ),
        meta: { label: 'Origem' },
        enableColumnFilter: false,
        enableSorting: false,
        size: 180,
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: ({ column }: { column: Column<Candidato, unknown> }) => (
          <DataTableColumnHeader column={column} title="Status" />
        ),
        cell: ({ cell, row }) => {
          const status = cell.getValue<Candidato['status']>()
          const candidato = row.original
          const statusConfig = {
            approved: {
              label: 'Aprovado',
              variant: 'default' as const,
              className: 'bg-green-100 text-green-800',
              icon: CheckCircle,
            },
            pending: {
              label: 'Pendente',
              variant: 'default' as const,
              className: 'bg-yellow-100 text-yellow-800',
              icon: Clock,
            },
            cancelled: {
              label: getStatusDisplayLabel(candidato),
              variant: 'secondary' as const,
              className:
                candidato.statusBackend === 'vaga_congelada' ||
                candidato.statusBackend === 'vaga_descontinuada'
                  ? 'bg-gray-100 text-gray-800'
                  : 'text-red-600 border-red-200 bg-red-50',
              icon: XCircle,
            },
            rejected: {
              label: 'Recusado',
              variant: 'secondary' as const,
              className: 'text-red-600 border-red-200 bg-red-50',
              icon: XCircle,
            },
          }

          const config = statusConfig[status]
          const StatusIcon = config.icon

          return (
            <Badge variant={config.variant} className={config.className}>
              <StatusIcon className="w-3 h-3 mr-1" />
              {config.label}
            </Badge>
          )
        },
        // Status e Etapa filtram pelo modal "Filtrar", não pela barra.
        meta: { label: 'Status' },
        enableColumnFilter: false,
        size: 120,
      },
    ],
    []
  )

  const table = useReactTable({
    data: candidatos,
    columns,
    getRowId: row => row.id,
    state: {
      sorting,
      columnFilters,
      pagination,
      columnVisibility: colunasVisiveisPara(ordenacao, columnVisibility),
    },
    onSortingChange: handleSortingChange,
    onColumnFiltersChange: setColumnFilters,
    onPaginationChange: handlePaginationChange,
    onColumnVisibilityChange: updater =>
      setColumnVisibility(prev =>
        typeof updater === 'function' ? updater(prev) : updater
      ),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualPagination: true,
    manualFiltering: true,
    pageCount: apiPagination?.totalPages || 0,
    rowCount: apiPagination?.total || 0,
  })

  const handleBulkConfirmCandidatos = React.useCallback(async () => {
    try {
      const selectedRows = table.getFilteredSelectedRowModel().rows
      const candidatosToConfirm = selectedRows
        .map(row => row.original)
        .filter(candidato => candidato.status !== 'approved')

      if (candidatosToConfirm.length === 0) {
        return
      }

      const cpfs = candidatosToConfirm.map(c => c.cpf)
      await updateMultipleCandidatoStatuses(cpfs, 'approved')

      table.resetRowSelection()
      toast.success(
        `${candidatosToConfirm.length} candidato(s) confirmado(s) com sucesso!`
      )
    } catch (error) {
      console.error('Erro ao confirmar candidatos em lote:', error)
      toast.error('Erro ao confirmar candidatos', {
        description: error instanceof Error ? error.message : 'Erro inesperado',
      })
    }
  }, [table, updateMultipleCandidatoStatuses])

  const handleBulkSetPending = React.useCallback(async () => {
    try {
      const selectedRows = table.getFilteredSelectedRowModel().rows
      const candidatosToSetPending = selectedRows
        .map(row => row.original)
        .filter(candidato => candidato.status !== 'pending')

      if (candidatosToSetPending.length === 0) {
        return
      }

      const cpfs = candidatosToSetPending.map(c => c.cpf)
      await updateMultipleCandidatoStatuses(cpfs, 'pending')

      table.resetRowSelection()
      toast.success(
        `${candidatosToSetPending.length} candidato(s) definido(s) como pendente(s)!`
      )
    } catch (error) {
      console.error('Erro ao definir candidatos como pendentes em lote:', error)
      toast.error('Erro ao definir candidatos como pendentes', {
        description: error instanceof Error ? error.message : 'Erro inesperado',
      })
    }
  }, [table, updateMultipleCandidatoStatuses])

  const handleBulkRejectCandidatos = React.useCallback(async () => {
    try {
      const selectedRows = table.getFilteredSelectedRowModel().rows
      const candidatosToReject = selectedRows
        .map(row => row.original)
        .filter(candidato => candidato.status !== 'rejected')

      if (candidatosToReject.length === 0) {
        return
      }

      const cpfs = candidatosToReject.map(c => c.cpf)
      await updateMultipleCandidatoStatuses(cpfs, 'rejected')

      table.resetRowSelection()
      toast.success(`${candidatosToReject.length} candidato(s) reprovado(s)!`)
    } catch (error) {
      console.error('Erro ao reprovar candidatos em lote:', error)
      toast.error('Erro ao reprovar candidatos', {
        description: error instanceof Error ? error.message : 'Erro inesperado',
      })
    }
  }, [table, updateMultipleCandidatoStatuses])

  const handleBulkAdvanceEtapa = React.useCallback(async () => {
    try {
      const selectedRows = table.getFilteredSelectedRowModel().rows
      const selectedCandidatos = selectedRows.map(row => row.original)

      if (selectedCandidatos.length === 0) {
        return
      }

      const first = selectedCandidatos[0]

      const getStageKey = (candidato: Candidato) =>
        `${candidato.vaga?.id ?? ''}::${
          candidato.currentEtapaId ?? '__candidatura_recebida__'
        }`

      const allSameStage = selectedCandidatos.every(
        candidato => getStageKey(candidato) === getStageKey(first)
      )

      if (!allSameStage) {
        toast.error(
          'Só é possível avançar etapa em massa para candidatos na mesma etapa.'
        )
        return
      }

      const etapas = first.vaga?.etapas ?? []

      if (etapas.length === 0) {
        toast.error('Esta vaga não possui etapas configuradas.')
        return
      }

      let nextEtapaId: string | null = null

      if (first.currentEtapaId == null) {
        nextEtapaId = etapas[0]?.id ?? null
      } else {
        const currentIndex = etapas.findIndex(
          etapa => etapa.id === first.currentEtapaId
        )

        if (currentIndex < 0) {
          toast.error('Etapa atual não encontrada na vaga.')
          return
        }

        const nextEtapa = etapas[currentIndex + 1] ?? null

        if (!nextEtapa) {
          toast.info(
            'Os candidatos selecionados já estão na última etapa do processo.'
          )
          return
        }

        nextEtapaId = nextEtapa.id
      }

      if (!nextEtapaId) {
        toast.error('Não foi possível determinar a próxima etapa.')
        return
      }

      const cpfs = selectedCandidatos.map(c => c.cpf)

      await updateMultipleCandidatoEtapas(cpfs, nextEtapaId)

      table.resetRowSelection()
      toast.success(
        'Etapa avançada com sucesso para os candidatos selecionados.'
      )
    } catch (error) {
      console.error('Erro ao avançar etapa em lote:', error)
      toast.error('Erro ao avançar etapa dos candidatos', {
        description: error instanceof Error ? error.message : 'Erro inesperado',
      })
    }
  }, [table, updateMultipleCandidatoEtapas])

  const buildCandidaturasWorkbook = React.useCallback(
    (candidatosToExport: Candidato[]) => {
      const customTitles = Array.from(
        new Set(
          candidatosToExport.flatMap(c =>
            (c.customFields ?? []).map(f => f.title)
          )
        )
      ).filter(Boolean)

      // Gerar headers e extrator de dados para currículo expandido
      const { headers: curriculumHeaders, dataExtractor } =
        buildExpandedCurriculumColumns(candidatosToExport)

      const headers = [
        'Nome',
        'CPF',
        'Idade',
        'E-mail',
        'Telefone',
        'Data de Inscrição',
        'Status',
        'Endereço',
        'Bairro',
        'Cidade',
        'Estado',
        ...customTitles,
        ...curriculumHeaders,
      ]

      const worksheetData = candidatosToExport.map(c => {
        const age = c.dataNascimento
          ? calcAgeFromBirthDate(c.dataNascimento)
          : null
        const row: Record<string, string | number> = {
          Nome: c.candidateName ?? '',
          CPF: c.cpf ?? '',
          Idade: age !== null ? age : '',
          'E-mail': c.email ?? '',
          Telefone: c.phone ?? '',
          'Data de Inscrição': c.enrollmentDate
            ? new Date(c.enrollmentDate).toLocaleDateString('pt-BR')
            : '',
          Origem: origemCandidaturaLabel(c.origem),
          Status: getStatusDisplayLabel(c),
          Endereço: c.address ?? '',
          Bairro: c.neighborhood ?? '',
          Cidade: c.city ?? '',
          Estado: c.state ?? '',
        }
        customTitles.forEach(title => {
          const field = c.customFields?.find(f => f.title === title)
          row[title] = field?.value ?? ''
        })

        // Adicionar dados de currículo expandido
        const curriculumData = dataExtractor(c)
        Object.assign(row, curriculumData)

        return row
      })

      const workbook = XLSX.utils.book_new()
      const worksheet = XLSX.utils.json_to_sheet(worksheetData)
      const columnWidths = headers.map((_, i) => {
        const key = headers[i]
        const maxLen = Math.max(
          key.length,
          ...worksheetData.map(r => String(r[key] ?? '').length)
        )
        return { wch: Math.min(Math.max(maxLen + 2, 10), 50) }
      })
      worksheet['!cols'] = columnWidths
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Candidaturas')
      return workbook
    },
    []
  )

  const handleDownloadSpreadsheet = React.useCallback(async () => {
    setIsExporting(true)
    try {
      // A API entrega até 1000 candidaturas por página e, pedindo mais, volta
      // para 10 sem avisar: a lista inteira vem página a página.
      const { candidatos: allCandidatos, total } =
        await buscarTodasAsCandidaturas<Candidato>(async (page, perPage) => {
          const params = parametrosDaListaDeCandidatos({
            empregabilidadeId,
            page,
            perPage,
          })
          const res = await fetch(`/api/empregabilidade/candidaturas?${params}`)
          if (!res.ok) throw new Error('Falha ao buscar candidaturas')
          const json = await res.json()
          return paginaDeCandidaturas<Candidato>(
            json.candidatos ?? [],
            json.pagination
          )
        })
      if (allCandidatos.length === 0) {
        toast.info('Nenhuma candidatura para exportar')
        return
      }

      const workbook = buildCandidaturasWorkbook(allCandidatos)
      const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, -5)
      const safeTitle = (empregabilidadeTitle ?? empregabilidadeId)
        .replace(/[^a-zA-Z0-9\s]/g, '_')
        .replace(/\s+/g, '_')
      XLSX.writeFile(
        workbook,
        `candidaturas_vaga_${safeTitle}_${timestamp}.xlsx`
      )
      toast.success('Planilha exportada com sucesso', {
        description: `${total} candidatura(s) na planilha`,
      })
    } catch (err) {
      console.error('Erro ao exportar candidaturas:', err)
      toast.error('Erro ao exportar planilha', {
        description: err instanceof Error ? err.message : 'Erro inesperado',
      })
    } finally {
      setIsExporting(false)
    }
  }, [empregabilidadeId, empregabilidadeTitle, buildCandidaturasWorkbook])

  const handleDownloadSpreadsheetSelected = React.useCallback(() => {
    const selectedRows = table.getFilteredSelectedRowModel().rows
    const candidatosToExport = selectedRows.map(row => row.original)

    if (candidatosToExport.length === 0) {
      toast.info('Selecione ao menos um candidato para exportar')
      return
    }

    try {
      const workbook = buildCandidaturasWorkbook(candidatosToExport)
      const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, -5)
      const safeTitle = (empregabilidadeTitle ?? empregabilidadeId)
        .replace(/[^a-zA-Z0-9\s]/g, '_')
        .replace(/\s+/g, '_')
      XLSX.writeFile(
        workbook,
        `candidaturas_selecionadas_${safeTitle}_${timestamp}.xlsx`
      )
      toast.success(
        `${candidatosToExport.length} candidatura(s) exportada(s) com sucesso`
      )
    } catch (err) {
      console.error('Erro ao exportar candidaturas selecionadas:', err)
      toast.error('Erro ao exportar planilha', {
        description: err instanceof Error ? err.message : 'Erro inesperado',
      })
    }
  }, [
    table,
    empregabilidadeId,
    empregabilidadeTitle,
    buildCandidaturasWorkbook,
  ])

  // Mudar o filtro volta para a primeira página.
  function aplicarFiltroCandidatos(proximo: FiltroCandidatos) {
    setFiltroCandidatos(proximo)
    setPagination(atual => ({ ...atual, pageIndex: 0 }))
  }

  if (loading && candidatos.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size="lg" className="mx-auto" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <p className="text-red-500 mb-2">Erro ao carregar candidatos</p>
          <p className="text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {headerTitle && (
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-semibold tracking-tight">
            {headerTitle}
          </h2>
          <div className="flex items-center gap-2">
            {onAddCandidateClick && (
              <Button
                variant="outline"
                onClick={onAddCandidateClick}
                disabled={isAddCandidateDisabled}
              >
                <UserPlus className="mr-2 h-4 w-4" />
                Adicionar candidato
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleDownloadSpreadsheet}
              disabled={isExporting}
            >
              <FileDown className="mr-2 h-4 w-4" />
              {isExporting ? 'Exportando...' : 'Exportar XLSX'}
            </Button>
          </div>
        </div>
      )}

      {/* Summary Cards (resumo from API: aprovada, candidatura_enviada, reprovada) */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="flex items-center gap-3 p-4 bg-gray-50 border border-gray-200 rounded-lg">
            <div className="flex items-center justify-center w-10 h-10 bg-gray-100 rounded-lg">
              <User className="w-5 h-5 text-gray-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-700">
                {summary.total || 0}
              </p>
              <p className="text-sm text-gray-600">Total</p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="flex items-center justify-center w-10 h-10 bg-yellow-100 rounded-lg">
              <Clock className="w-5 h-5 text-yellow-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-yellow-700">
                {summary.pendingCount || 0}
              </p>
              <p className="text-sm text-yellow-600">Pendentes</p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-lg">
            <div className="flex items-center justify-center w-10 h-10 bg-green-100 rounded-lg">
              <CheckCircle className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-green-700">
                {summary.approvedCount || 0}
              </p>
              <p className="text-sm text-green-600">Aprovados</p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-center justify-center w-10 h-10 bg-red-100 rounded-lg">
              <XCircle className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-red-700">
                {summary.rejectedCount || 0}
              </p>
              <p className="text-sm text-red-600">Recusados</p>
            </div>
          </div>
        </div>
      )}

      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetContent className="md:max-w-xl!">
          <SheetHeader>
            <SheetTitle>Detalhes da Candidatura</SheetTitle>
            <SheetDescription>
              Informações completas do candidato e inscrição
            </SheetDescription>
          </SheetHeader>
          {selectedCandidato && (
            <>
              <div className="flex-1 overflow-y-auto py-6 pt-0 px-4">
                <div className="space-y-4">
                  {/* Candidate header */}
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-12 h-12 bg-card border border-border rounded-lg">
                      <User className="w-6 h-6 bg-background-light" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold">
                        {selectedCandidato.candidateName}
                      </h3>
                      <p className="text-sm text-muted-foreground">Candidato</p>
                    </div>
                  </div>

                  <Accordion
                    type="multiple"
                    defaultValue={['pessoais', 'candidatura']}
                    className="w-full"
                  >
                    {/* Informações Pessoais */}
                    <AccordionItem value="pessoais">
                      <AccordionTrigger className="text-sm font-medium">
                        Informações Pessoais
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="grid gap-4">
                          <div className="flex items-center gap-3">
                            <Hash className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                CPF
                              </Label>
                              <p className="font-mono text-sm">
                                {selectedCandidato.cpf}
                              </p>
                            </div>
                          </div>
                          {/* Campos de contato são sempre exibidos: omitir o
                              campo vazio esconde do operador que o dado está
                              faltando, em vez de mostrar que está. */}
                          <div className="flex items-center gap-3">
                            <Cake className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Idade
                              </Label>
                              <ContactValue
                                value={formatAgeLabel(
                                  selectedCandidato.dataNascimento
                                )}
                              />
                            </div>
                          </div>
                          {/* Campos de contato são sempre exibidos: omitir o
                              campo vazio esconde do operador que o dado está
                              faltando, em vez de mostrar que está. */}
                          <div className="flex items-center gap-3">
                            <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                E-mail
                              </Label>
                              <ContactValue value={selectedCandidato.email} />
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <Phone className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Telefone
                              </Label>
                              <ContactValue value={selectedCandidato.phone} />
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Endereço
                              </Label>
                              <ContactValue value={selectedCandidato.address} />
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Bairro
                              </Label>
                              <ContactValue
                                value={selectedCandidato.neighborhood}
                              />
                            </div>
                          </div>
                        </div>
                      </AccordionContent>
                    </AccordionItem>

                    {/* Informações da Candidatura */}
                    <AccordionItem value="candidatura">
                      <AccordionTrigger className="text-sm font-medium">
                        Informações da Candidatura
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="grid gap-4">
                          <div className="flex items-center gap-3">
                            <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Data de Inscrição
                              </Label>
                              <p>
                                {new Date(
                                  selectedCandidato.enrollmentDate
                                ).toLocaleDateString('pt-BR')}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <Route className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Origem
                              </Label>
                              <p>
                                {origemCandidaturaLabel(
                                  selectedCandidato.origem
                                )}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Status
                              </Label>
                              <div className="mt-1">
                                {(() => {
                                  const statusConfig = {
                                    approved: {
                                      label: 'Aprovado',
                                      className: 'bg-green-100 text-green-800',
                                    },
                                    pending: {
                                      label: 'Pendente',
                                      className:
                                        'bg-yellow-100 text-yellow-800',
                                    },
                                    cancelled: {
                                      label:
                                        getStatusDisplayLabel(
                                          selectedCandidato
                                        ),
                                      className:
                                        selectedCandidato.statusBackend ===
                                          'vaga_congelada' ||
                                        selectedCandidato.statusBackend ===
                                          'vaga_descontinuada'
                                          ? 'bg-gray-100 text-gray-800'
                                          : 'text-red-600 border-red-200 bg-red-50',
                                    },
                                    rejected: {
                                      label: 'Recusado',
                                      className:
                                        'text-red-600 border-red-200 bg-red-50',
                                    },
                                  }
                                  const config =
                                    statusConfig[selectedCandidato.status]
                                  return (
                                    <Badge className={config.className}>
                                      {config.label}
                                    </Badge>
                                  )
                                })()}
                              </div>
                            </div>
                          </div>
                        </div>
                      </AccordionContent>
                    </AccordionItem>

                    {/* Etapa no processo */}
                    {selectedCandidato.vaga?.etapas &&
                      selectedCandidato.vaga.etapas.length > 0 && (
                        <AccordionItem value="etapa">
                          <AccordionTrigger className="text-sm font-medium">
                            Etapa atual do candidato no processo
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="space-y-4">
                              {/* Box: lista de etapas */}
                              <ul className="rounded-lg border border-border bg-muted/30 divide-y divide-border overflow-hidden">
                                <li className="flex items-center justify-between gap-2 py-2 px-3">
                                  <span className="text-sm">
                                    <span className="text-muted-foreground font-mono mr-2">
                                      1.
                                    </span>
                                    Candidatura recebida (Padrão do sistema)
                                  </span>
                                  {selectedCandidato.currentEtapaId == null && (
                                    <Badge
                                      variant="secondary"
                                      className="shrink-0"
                                    >
                                      Atual
                                    </Badge>
                                  )}
                                </li>
                                {selectedCandidato.vaga.etapas.map(
                                  (etapa, index) => {
                                    const numeroEtapa = index + 2
                                    const isCurrent =
                                      selectedCandidato.currentEtapaId ===
                                      etapa.id
                                    return (
                                      <li
                                        key={etapa.id}
                                        className="flex items-center justify-between gap-2 py-2 px-3"
                                      >
                                        <span className="text-sm">
                                          <span className="text-muted-foreground font-mono mr-2">
                                            {numeroEtapa}.
                                          </span>
                                          {etapa.titulo ??
                                            `Etapa ${numeroEtapa}`}
                                        </span>
                                        {isCurrent && (
                                          <Badge
                                            variant="secondary"
                                            className="shrink-0"
                                          >
                                            Atual
                                          </Badge>
                                        )}
                                      </li>
                                    )
                                  }
                                )}
                              </ul>

                              <Separator />

                              {/* Mover candidato */}
                              <div className="space-y-2">
                                <Label className="text-sm font-medium">
                                  Mover candidato no processo
                                </Label>
                                <p className="text-xs text-muted-foreground">
                                  Escolha em qual etapa deseja posicionar este
                                  candidato (até mesmo em uma etapa anterior à
                                  atual)
                                </p>
                                <EtapaSelector
                                  etapas={selectedCandidato.vaga.etapas}
                                  currentEtapaId={
                                    selectedCandidato.currentEtapaId
                                  }
                                  candidatoId={selectedCandidato.id}
                                  canApprove={canApproveCandidatura}
                                  isRejected={
                                    selectedCandidato.status === 'rejected'
                                  }
                                  isApproved={
                                    selectedCandidato.status === 'approved'
                                  }
                                  onMoveEtapa={idEtapa =>
                                    handleSetEtapa(selectedCandidato, idEtapa)
                                  }
                                  onReject={() =>
                                    handleRejectCandidato(selectedCandidato)
                                  }
                                  onApprove={() =>
                                    handleConfirmCandidato(selectedCandidato)
                                  }
                                />
                              </div>
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      )}

                    {/* Informações Complementares */}
                    {selectedCandidato.customFields &&
                      selectedCandidato.customFields.length > 0 && (
                        <AccordionItem value="complementares">
                          <AccordionTrigger className="text-sm font-medium">
                            Informações Complementares
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="space-y-3">
                              {selectedCandidato.customFields.map(field => {
                                const info =
                                  informacoesComplementares.find(
                                    info => info.id === field.id
                                  ) || null
                                return (
                                  <div
                                    key={field.id}
                                    className="flex items-start gap-3"
                                  >
                                    <div className="flex-1">
                                      <Label className="text-sm text-muted-foreground">
                                        {info?.title || field.title}
                                      </Label>
                                      <div className="text-sm mt-1">
                                        <span className="font-medium">
                                          {field.value || (
                                            <span className="text-muted-foreground italic">
                                              (sem valor)
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      )}

                    {/* Currículo */}
                    {selectedCandidato.curriculo_snapshot &&
                      ((selectedCandidato.curriculo_snapshot.formacoes
                        ?.length ?? 0) > 0 ||
                        (selectedCandidato.curriculo_snapshot.idiomas?.length ??
                          0) > 0 ||
                        (selectedCandidato.curriculo_snapshot.experiencias
                          ?.length ?? 0) > 0 ||
                        (selectedCandidato.curriculo_snapshot.conquistas
                          ?.length ?? 0) > 0 ||
                        (selectedCandidato.curriculo_snapshot
                          .cursos_complementares?.length ?? 0) > 0 ||
                        !!selectedCandidato.curriculo_snapshot
                          .situacao_interesses) && (
                        <AccordionItem value="curriculo">
                          <AccordionTrigger className="text-sm font-medium">
                            Currículo
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="space-y-5">
                              {/* Formações */}
                              {(selectedCandidato.curriculo_snapshot.formacoes
                                ?.length ?? 0) > 0 && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <GraduationCap className="w-3.5 h-3.5" />
                                    Formações
                                  </h5>
                                  <ul className="space-y-3">
                                    {(
                                      selectedCandidato.curriculo_snapshot
                                        .formacoes ?? []
                                    ).map((f, i) => (
                                      <li
                                        key={f.nome_instituicao ?? i}
                                        className="rounded-md border border-border bg-muted/20 p-3 text-sm"
                                      >
                                        <p className="font-medium">
                                          {f.nome_curso ?? '—'} ·{' '}
                                          {f.nome_instituicao ?? '—'}
                                        </p>
                                        <p className="text-muted-foreground text-xs mt-1">
                                          {f.escolaridade?.descricao ?? ''}
                                          {f.status ? ` · ${f.status}` : ''}
                                          {f.ano_conclusao
                                            ? ` · ${f.ano_conclusao}`
                                            : ''}
                                        </p>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Idiomas */}
                              {(selectedCandidato.curriculo_snapshot.idiomas
                                ?.length ?? 0) > 0 && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <Languages className="w-3.5 h-3.5" />
                                    Idiomas
                                  </h5>
                                  <ul className="space-y-3">
                                    {(
                                      selectedCandidato.curriculo_snapshot
                                        .idiomas ?? []
                                    ).map((id, i) => (
                                      <li
                                        key={id.idioma?.descricao ?? i}
                                        className="rounded-md border border-border bg-muted/20 p-3 text-sm"
                                      >
                                        {id.idioma?.descricao ?? '—'}:{' '}
                                        <span className="text-muted-foreground">
                                          {id.nivel?.descricao ?? '—'}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Cursos complementares */}
                              {(selectedCandidato.curriculo_snapshot
                                .cursos_complementares?.length ?? 0) > 0 && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <GraduationCap className="w-3.5 h-3.5" />
                                    Cursos complementares
                                  </h5>
                                  <ul className="space-y-2">
                                    {(
                                      selectedCandidato.curriculo_snapshot
                                        ?.cursos_complementares ?? []
                                    ).map((c, i) => (
                                      <li
                                        key={c.nome_curso ?? i}
                                        className="text-sm"
                                      >
                                        {c.nome_curso ?? '—'}
                                        {c.nome_instituicao
                                          ? ` · ${c.nome_instituicao}`
                                          : ''}
                                        {c.ano_conclusao
                                          ? ` (${c.ano_conclusao})`
                                          : ''}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Experiências */}
                              {(selectedCandidato.curriculo_snapshot
                                .experiencias?.length ?? 0) > 0 && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <Briefcase className="w-3.5 h-3.5" />
                                    Experiências
                                  </h5>
                                  <ul className="space-y-3">
                                    {(
                                      selectedCandidato.curriculo_snapshot
                                        ?.experiencias ?? []
                                    ).map((e, i) => (
                                      <li
                                        key={e.empresa ?? i}
                                        className="rounded-md border border-border bg-muted/20 p-3 text-sm"
                                      >
                                        <p className="font-medium">
                                          {e.cargo ?? '—'} · {e.empresa ?? '—'}
                                          {e.eh_trabalho_atual && (
                                            <Badge
                                              variant="secondary"
                                              className="ml-2 text-xs"
                                            >
                                              Atual
                                            </Badge>
                                          )}
                                        </p>
                                        {e.tempo_experiencia_meses != null && (
                                          <p className="text-muted-foreground text-xs mt-1">
                                            {e.tempo_experiencia_meses} meses
                                            {e.experiencia_comprovada_ct
                                              ? ' · Comprovada (CT)'
                                              : ''}
                                          </p>
                                        )}
                                        {e.descricao_atividades && (
                                          <ExpandableText
                                            text={e.descricao_atividades}
                                            className="text-muted-foreground mt-1"
                                          />
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Conquistas */}
                              {(selectedCandidato.curriculo_snapshot.conquistas
                                ?.length ?? 0) > 0 && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <Award className="w-3.5 h-3.5" />
                                    Conquistas
                                  </h5>
                                  <ul className="space-y-3">
                                    {(
                                      selectedCandidato.curriculo_snapshot
                                        ?.conquistas ?? []
                                    ).map((q, i) => (
                                      <li
                                        key={q.titulo ?? i}
                                        className="rounded-md border border-border bg-muted/20 p-3 text-sm"
                                      >
                                        <span className="font-medium">
                                          {q.titulo ?? '—'}
                                        </span>
                                        {q.tipo_conquista?.descricao && (
                                          <span className="text-muted-foreground">
                                            {' '}
                                            · {q.tipo_conquista.descricao}
                                          </span>
                                        )}
                                        {q.descricao && (
                                          <ExpandableText
                                            text={q.descricao}
                                            className="text-muted-foreground mt-0.5"
                                          />
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Situação e interesses */}
                              {selectedCandidato.curriculo_snapshot
                                .situacao_interesses && (
                                <div>
                                  <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2 mb-2">
                                    <User className="w-3.5 h-3.5" />
                                    Situação e interesses
                                  </h5>
                                  <div className="rounded-md border border-border bg-muted/20 p-3 text-sm space-y-1">
                                    {selectedCandidato.curriculo_snapshot
                                      .situacao_interesses.situacao
                                      ?.descricao && (
                                      <p>
                                        Situação:{' '}
                                        {
                                          selectedCandidato.curriculo_snapshot
                                            .situacao_interesses.situacao
                                            .descricao
                                        }
                                      </p>
                                    )}
                                    {selectedCandidato.curriculo_snapshot
                                      .situacao_interesses.disponibilidade
                                      ?.descricao && (
                                      <p>
                                        Disponibilidade:{' '}
                                        {
                                          selectedCandidato.curriculo_snapshot
                                            .situacao_interesses.disponibilidade
                                            .descricao
                                        }
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      )}

                    {/* Habilidades e competências (sempre o último item) */}
                    <HabilidadesCompetenciasItem
                      key={selectedCandidato.id}
                      snapshot={selectedCandidato.curriculo_snapshot}
                    />
                  </Accordion>
                </div>
              </div>

              <SheetFooter className="gap-2 px-4 py-3 bg-[#F1F1F4] dark:bg-zinc-900 shadow-[0_-4px_16px_0_rgba(0,0,0,0.15)]">
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => setShowRejectConfirm(true)}
                    size="lg"
                    className="w-44! h-10! rounded-[10px] bg-[#D32F2F] text-white hover:bg-[#B71C1C] shrink-0"
                    disabled={
                      selectedCandidato.status === 'rejected' ||
                      selectedCandidato.status === 'approved'
                    }
                  >
                    <XCircle className="mr-2 h-4 w-4" />
                    Recusar candidato
                  </Button>

                  <Button
                    onClick={() => {
                      const etapas = selectedCandidato.vaga?.etapas ?? []
                      if (etapas.length === 0 || isAdvancingEtapa) return
                      const nextId =
                        selectedCandidato.currentEtapaId == null
                          ? etapas[0]?.id
                          : (() => {
                              const idx = etapas.findIndex(
                                e => e.id === selectedCandidato.currentEtapaId
                              )
                              return idx >= 0 ? etapas[idx + 1]?.id : undefined
                            })()
                      if (nextId) {
                        setIsAdvancingEtapa(true)
                        handleSetEtapa(selectedCandidato, nextId).finally(() =>
                          setIsAdvancingEtapa(false)
                        )
                      }
                    }}
                    size="lg"
                    className="w-40! h-10! rounded-[10px] bg-[#1976D2] text-white hover:bg-[#1565C0]"
                    disabled={
                      isAdvancingEtapa ||
                      selectedCandidato.status === 'rejected' ||
                      selectedCandidato.status === 'approved' ||
                      !selectedCandidato.vaga?.etapas?.length ||
                      (() => {
                        const etapas = selectedCandidato.vaga.etapas ?? []
                        if (etapas.length === 0) return true
                        if (selectedCandidato.currentEtapaId == null)
                          return false
                        const idx = etapas.findIndex(
                          e => e.id === selectedCandidato.currentEtapaId
                        )
                        return idx < 0 || idx >= etapas.length - 1
                      })()
                    }
                  >
                    {isAdvancingEtapa ? (
                      <LoadingSpinner size="sm" className="mr-2 shrink-0" />
                    ) : (
                      <ArrowRight className="mr-2 h-4 w-4" />
                    )}
                    Avançar etapa
                  </Button>

                  <CandidaturaActionsDropdown
                    canApprove={canApproveCandidatura}
                    isPending={selectedCandidato.status === 'pending'}
                    isApproved={selectedCandidato.status === 'approved'}
                    isBlocked={
                      selectedCandidato.status === 'rejected' ||
                      selectedCandidato.status === 'approved'
                    }
                    onSetPending={() =>
                      handleSetPendingCandidato(selectedCandidato)
                    }
                    onApprove={() => handleConfirmCandidato(selectedCandidato)}
                  />
                </div>

                {(selectedCandidato.status === 'rejected' ||
                  selectedCandidato.status === 'approved') && (
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {selectedCandidato.status === 'rejected'
                        ? 'Candidato recusado. Não é possível alterar o status ou a etapa.'
                        : 'Candidato aprovado. Não é possível alterar o status ou a etapa.'}
                    </p>
                  </div>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      <FiltroCandidatosDialog
        open={filtrandoCandidatos}
        onOpenChange={setFiltrandoCandidatos}
        filtro={filtroCandidatos}
        onAplicar={aplicarFiltroCandidatos}
        etapas={etapasDaVaga}
      />

      {selectedCandidato && (
        <ConfirmDialog
          open={showRejectConfirm}
          onOpenChange={setShowRejectConfirm}
          title="Atenção!"
          description="Recusar um candidato é uma ação definitiva. Deseja continuar?"
          confirmText="Sim"
          cancelText="Não"
          variant="destructive"
          onConfirm={() => handleRejectCandidato(selectedCandidato)}
        />
      )}

      <DataTable table={table} onRowClick={handleRowClick}>
        <DataTableToolbar table={table}>
          <Select value={ordenacao} onValueChange={mudarOrdenacao}>
            <SelectTrigger
              aria-label="Ordenar candidatos"
              className="data-[size=default]:h-8 lg:data-[size=default]:h-12"
            >
              <span className="flex items-center gap-2">
                <span>Ordenar por:</span>
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recentes">
                <span className="flex items-center gap-2">
                  <Clock className="text-foreground" />
                  Mais recentes
                </span>
              </SelectItem>
              <SelectItem value="pontuacao">
                <span className="flex items-center gap-2">
                  <RankingIcon />
                  Ranking
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
          <BotaoFiltro
            filtro={filtroCandidatos}
            onClick={() => setFiltrandoCandidatos(true)}
            className="h-8 lg:h-12"
          />
        </DataTableToolbar>
        <FiltrosAplicados
          filtro={filtroCandidatos}
          onChange={aplicarFiltroCandidatos}
          etapas={etapasDaVaga}
        />

        <DataTableActionBar table={table}>
          <DataTableActionBarSelection table={table} />
          {canApproveCandidatura && (
            <DataTableActionBarAction
              tooltip="Aprovar todos os candidatos selecionados"
              onClick={handleBulkConfirmCandidatos}
            >
              <CheckCircle className="mr-2 h-4 w-4" />
              Aprovar candidatos
            </DataTableActionBarAction>
          )}
          <DataTableActionBarAction
            tooltip="Reprovar todos os candidatos selecionados"
            onClick={handleBulkRejectCandidatos}
          >
            <XCircle className="mr-2 h-4 w-4" />
            Reprovar candidatos
          </DataTableActionBarAction>
          <DataTableActionBarAction
            tooltip="Definir todos os candidatos selecionados como pendentes (candidatura enviada)"
            onClick={handleBulkSetPending}
          >
            <Clock className="mr-2 h-4 w-4" />
            Definir como pendente
          </DataTableActionBarAction>
          <DataTableActionBarAction
            tooltip="Só é possível avançar etapa em massa para candidatos na mesma etapa."
            onClick={handleBulkAdvanceEtapa}
          >
            <ArrowRight className="mr-2 h-4 w-4" />
            Avançar etapa
          </DataTableActionBarAction>
          <DataTableActionBarAction
            tooltip="Exportar candidaturas selecionadas para XLSX"
            onClick={handleDownloadSpreadsheetSelected}
          >
            <FileDown className="mr-2 h-4 w-4" />
            Exportar XLSX
          </DataTableActionBarAction>
        </DataTableActionBar>
      </DataTable>

      {/* New Candidate Dialog */}
      <NewCandidateDialog
        open={showNewCandidateDialog}
        onOpenChange={setShowNewCandidateDialog}
        vagaId={empregabilidadeId}
        vagaTitle={empregabilidadeTitle || 'esta vaga'}
        informacoesComplementares={informacoesComplementares}
        onSuccess={refetch}
      />
    </div>
  )
}
