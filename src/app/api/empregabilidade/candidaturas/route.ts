import {
  getApiV1EmpregabilidadeCandidaturas,
  postApiV1EmpregabilidadeCandidaturas,
} from '@/http-gorio/empregabilidade-candidaturas/empregabilidade-candidaturas'
import type { GetApiV1EmpregabilidadeCandidaturasParams } from '@/http-gorio/models/getApiV1EmpregabilidadeCandidaturasParams'
import { cleanCPF } from '@/lib/cpf-validator'
import {
  buscarTodasAsCandidaturas,
  paginaDeCandidaturas,
} from '@/lib/exportacao-candidaturas'
import { notaTotal } from '@/lib/ordenacao-candidatos'
import { parametrosDaApiDeCandidaturas } from '@/lib/parametros-candidaturas'
import { sanitizeRmiValue } from '@/lib/rmi-value'
import { mapBackendStatusToFrontend } from '@/lib/status-config/empregabilidade'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)

    const idVaga =
      searchParams.get('id_vaga') ||
      searchParams.get('empregabilidadeId') ||
      undefined
    // Do que a API devolve, só a nota total vai ao navegador: o recrutador vê a
    // nota ao lado do candidato, mas não o detalhamento por critério.
    const params = parametrosDaApiDeCandidaturas(
      searchParams
    ) as GetApiV1EmpregabilidadeCandidaturasParams
    const { page = 1, pageSize = 10 } = params

    // Call Orval client
    const response = await getApiV1EmpregabilidadeCandidaturas(params)

    if (response.status === 200) {
      const data = response.data as any

      // Backend returns { data: [...], meta: {...} } structure
      const candidaturas = data.data || data.candidaturas || []

      const mapCandidatura = (c: any) => {
        const vagaInfos =
          (c.vaga?.informacoes_complementares as any[] | undefined) || []

        const endereco = c.personal_info?.endereco
        const logradouro = sanitizeRmiValue(endereco?.logradouro)
        const tipoLogradouro = sanitizeRmiValue(endereco?.tipo_logradouro)
        const numero = sanitizeRmiValue(endereco?.numero)

        return {
          id: c.id,
          candidateName:
            c.nome ||
            c.curriculo_snapshot?.nome ||
            c.curriculo_snapshot?.nome_completo ||
            'Nome não disponível',
          cpf: c.cpf,
          dataNascimento: c.personal_info?.data_nascimento ?? undefined,
          // O RMI prevalece: candidatura.email guarda a claim do token do
          // Keycloak no instante da candidatura, então não acompanha o e-mail
          // que o cidadão atualiza depois no app. Fica só como fallback.
          email:
            sanitizeRmiValue(c.personal_info?.email) ||
            sanitizeRmiValue(c.email),
          phone: sanitizeRmiValue(c.personal_info?.celular),
          enrollmentDate: c.created_at,
          origem: c.origem ?? null,
          pontuacao: notaTotal(c.pontuacao),
          status: mapBackendStatusToFrontend(c.status),
          /** Raw backend status for display (e.g. "Vaga congelada" vs "Vaga encerrada" when status is cancelled) */
          statusBackend: c.status,
          address: logradouro
            ? `${tipoLogradouro} ${logradouro}${numero ? `, ${numero}` : ''}`.trim()
            : '',
          neighborhood: sanitizeRmiValue(endereco?.bairro),
          city: sanitizeRmiValue(endereco?.municipio),
          state: sanitizeRmiValue(endereco?.estado),
          currentEtapaId: c.id_etapa_atual ?? null,
          vaga: c.vaga
            ? {
                id: c.vaga.id,
                titulo: c.vaga.titulo,
                etapas: (c.vaga.etapas || [])
                  .slice()
                  .sort(
                    (a: { ordem: number }, b: { ordem: number }) =>
                      a.ordem - b.ordem
                  )
                  .map((e: any) => ({
                    id: e.id,
                    titulo: e.titulo,
                    descricao: e.descricao,
                    ordem: e.ordem,
                  })),
              }
            : undefined,
          customFields: (c.respostas_info_complementares || []).map(
            (r: any) => {
              const info =
                vagaInfos.find(inf => inf.id === r.id_info) || undefined

              return {
                id: r.id_info,
                title: info?.titulo || r.titulo || `Campo ${r.id_info}`,
                field_type: 'text',
                value: r.resposta,
              }
            }
          ),
          curriculo_snapshot: c.curriculo_snapshot ?? undefined,
        }
      }

      const candidatos = candidaturas.map(mapCandidatura)

      console.log(`Mapped ${candidatos.length} candidatos`)

      // Summary: use resumo from API when present (backend returns resumo with counts per status)
      let summary = {
        total: 0,
        pendingCount: 0,
        approvedCount: 0,
        rejectedCount: 0,
        cancelledCount: 0,
      }
      const resumo = data.resumo as
        | {
            aprovada?: number
            candidatura_enviada?: number
            reprovada?: number
            vaga_congelada?: number
            vaga_descontinuada?: number
          }
        | undefined
      if (resumo) {
        const aprovada = resumo.aprovada ?? 0
        const candidaturaEnviada = resumo.candidatura_enviada ?? 0
        const reprovada = resumo.reprovada ?? 0
        const vagaCongelada = resumo.vaga_congelada ?? 0
        const vagaDescontinuada = resumo.vaga_descontinuada ?? 0
        summary = {
          total:
            aprovada +
            candidaturaEnviada +
            reprovada +
            vagaCongelada +
            vagaDescontinuada,
          pendingCount: candidaturaEnviada,
          approvedCount: aprovada,
          rejectedCount: reprovada,
          cancelledCount: vagaCongelada + vagaDescontinuada,
        }
      } else if (idVaga) {
        // Fallback: when API does not return resumo, fetch full list and compute (legacy).
        // A API entrega até 1000 por página e, pedindo mais, volta para 10 sem
        // erro: a lista inteira vem página a página.
        try {
          const { candidatos: allMapped } = await buscarTodasAsCandidaturas(
            async (summaryPage, summaryPageSize) => {
              const summaryResponse = await getApiV1EmpregabilidadeCandidaturas(
                {
                  page: summaryPage,
                  pageSize: summaryPageSize,
                  vagaId: idVaga,
                }
              )
              if (summaryResponse.status !== 200) {
                throw new Error(
                  `Falha ao buscar candidaturas (${summaryResponse.status})`
                )
              }
              const summaryData = summaryResponse.data as any
              return paginaDeCandidaturas<ReturnType<typeof mapCandidatura>>(
                (summaryData.data || summaryData.candidaturas || []).map(
                  mapCandidatura
                ),
                {
                  total: summaryData.meta?.total,
                  totalPages: summaryData.meta?.total_pages,
                }
              )
            }
          )
          summary = {
            total: allMapped.length,
            pendingCount: allMapped.filter((c: any) => c.status === 'pending')
              .length,
            approvedCount: allMapped.filter((c: any) => c.status === 'approved')
              .length,
            rejectedCount: allMapped.filter((c: any) => c.status === 'rejected')
              .length,
            cancelledCount: allMapped.filter(
              (c: any) => c.status === 'cancelled'
            ).length,
          }
        } catch (summaryError) {
          // Resumo incompleto não vale: fica zerado, como quando a API falhava.
          console.error(
            'Erro ao calcular o resumo das candidaturas:',
            summaryError instanceof Error ? summaryError.message : 'Erro'
          )
        }
      }

      return NextResponse.json({
        candidatos,
        summary,
        pagination: {
          page: data.meta?.page || page,
          perPage: data.meta?.page_size || pageSize,
          total: data.meta?.total || candidatos.length,
          totalPages:
            data.meta?.total_pages ||
            Math.ceil(
              (data.meta?.total || candidatos.length) /
                (data.meta?.page_size || pageSize)
            ),
        },
        success: true,
      })
    }

    return NextResponse.json(
      { error: 'Failed to fetch candidaturas' },
      { status: response.status }
    )
  } catch (error) {
    console.error('Error fetching candidaturas:', error)
    return NextResponse.json(
      {
        error: 'Internal server error',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    // JSON inválido vira 400 sem log: a mensagem do SyntaxError traz um
    // trecho do corpo da requisição (CPF, nome, e-mail).
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Corpo da requisição inválido' },
        { status: 400 }
      )
    }

    // Validate required fields
    if (!body.cpf) {
      return NextResponse.json({ error: 'CPF é obrigatório' }, { status: 400 })
    }

    if (!body.id_vaga) {
      return NextResponse.json(
        { error: 'ID da vaga é obrigatório' },
        { status: 400 }
      )
    }

    // Clean CPF (remove formatting)
    const cpfLimpo = cleanCPF(body.cpf)

    // Validate CPF length after cleaning
    if (cpfLimpo.length !== 11) {
      return NextResponse.json(
        { error: 'CPF deve ter 11 dígitos' },
        { status: 400 }
      )
    }

    // Call Orval client to create candidatura
    const response = await postApiV1EmpregabilidadeCandidaturas({
      cpf: cpfLimpo,
      nome: body.nome,
      email: body.email,
      id_vaga: body.id_vaga,
      respostas_info_complementares: body.respostas_info_complementares || [],
      // Status will default to "candidatura_enviada" in backend
    })

    console.log('API Response status:', response.status)
    console.log('Candidatura created with id:', response.data?.id)
    console.log(
      'curriculo_snapshot populated?',
      !!response.data?.curriculo_snapshot
    )

    if (response.status === 201) {
      console.log('Candidatura created successfully')
      return NextResponse.json(
        {
          success: true,
          candidatura: response.data,
        },
        { status: 201 }
      )
    }

    // Handle non-201 responses
    console.error('Unexpected response status:', response.status)
    return NextResponse.json(
      { error: 'Erro ao criar candidatura' },
      { status: response.status }
    )
  } catch (error: any) {
    // SyntaxError de parse traz um trecho do corpo parseado: loga só o tipo.
    console.error(
      'Error creating candidatura:',
      error instanceof SyntaxError ? error.name : error
    )

    // Try to extract error message from response
    const errorMessage = error?.message || 'Unknown error'
    const errorResponse = error?.response

    // Map specific backend errors to user-friendly messages
    if (
      errorMessage.includes('já existe') ||
      errorMessage.includes('já se candidatou')
    ) {
      return NextResponse.json(
        { error: 'Este CPF já está inscrito nesta vaga' },
        { status: 409 }
      )
    }

    if (
      errorMessage.includes('não encontrada') ||
      errorMessage.includes('not found')
    ) {
      return NextResponse.json(
        { error: 'Vaga não encontrada' },
        { status: 404 }
      )
    }

    if (
      errorMessage.includes('expirada') ||
      errorMessage.includes('não está ativa') ||
      errorMessage.includes('expired')
    ) {
      return NextResponse.json(
        { error: 'Esta vaga não está mais ativa' },
        { status: 400 }
      )
    }

    // Check if it's a validation error (400)
    if (errorResponse?.status === 400) {
      return NextResponse.json(
        {
          error: 'Dados inválidos',
          message: errorMessage,
        },
        { status: 400 }
      )
    }

    // Check if it's a conflict error (409)
    if (errorResponse?.status === 409) {
      return NextResponse.json(
        { error: 'Este CPF já está inscrito nesta vaga' },
        { status: 409 }
      )
    }

    // Generic error
    return NextResponse.json(
      {
        error: 'Erro interno ao criar candidatura',
        message: errorMessage,
      },
      { status: 500 }
    )
  }
}
