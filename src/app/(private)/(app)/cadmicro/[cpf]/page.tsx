'use client'

import { ContentLayout } from '@/components/admin-panel/content-layout'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  getCadmicroErrorMessage,
  useCadmicroPessoa,
} from '@/hooks/use-cadmicro'
import {
  MENSAGEM_PESSOA_NAO_ENCONTRADA,
  hrefDaBuscaPorCpf,
  idDoEquipamento,
  nomeDoContato,
  textoOuNaoInformado,
} from '@/lib/cadmicro-format'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useEffect, useState } from 'react'
import {
  CopiarCpfButton,
  CopiarTextoButton,
  CpfTexto,
} from '../components/contato-info'
import { EquipamentoCard } from '../components/equipamento-card'
import { ConsultaSkeleton } from '../components/estados'

export default function CadmicroDetalhePage({
  params,
}: {
  params: Promise<{ cpf: string }>
}) {
  const { cpf } = use(params)
  const router = useRouter()
  const { data, isLoading, error, cpfValido, renovarArquivos } =
    useCadmicroPessoa(cpf)
  const [destacado, setDestacado] = useState<string | null>(null)
  const carregado = data !== undefined

  // Âncora `#veiculo-{id}` (vinda da busca por série): rola até o equipamento e
  // o destaca. Só uma vez, quando os dados chegam: renovar as URLs assinadas
  // não pode puxar a tela de volta.
  useEffect(() => {
    if (!carregado) return
    const id = window.location.hash.slice(1)
    if (!id.startsWith('veiculo-')) return
    const element = document.getElementById(id)
    if (!element) return
    element.scrollIntoView({ block: 'start' })
    setDestacado(id)
  }, [carregado])

  const nome = data ? nomeDoContato(data.person) : null

  function voltar() {
    // Voltar pelo histórico mantém a busca de origem (CPF ou nº de série)
    if (window.history.length > 1) router.back()
    else router.push(hrefDaBuscaPorCpf(cpf))
  }

  return (
    <ContentLayout title="CadMicro - consulta de cadastro">
      <div className="space-y-4">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link
                  href="/cadmicro"
                  className="inline-flex min-h-11 items-center"
                >
                  CadMicro
                </Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{nome ?? 'Consulta'}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <Button
          type="button"
          variant="outline"
          className="h-11 w-full sm:w-auto"
          onClick={voltar}
        >
          <ArrowLeft className="size-4" aria-hidden />
          Voltar para a consulta
        </Button>

        {!cpfValido ? (
          <Indisponivel message="CPF inválido." />
        ) : isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-8 w-64" />
            <ConsultaSkeleton />
          </div>
        ) : error ? (
          <Indisponivel message={getCadmicroErrorMessage(error)} />
        ) : data === null ? (
          <Indisponivel message={MENSAGEM_PESSOA_NAO_ENCONTRADA} />
        ) : data ? (
          <div className="space-y-6">
            <h2 className="break-words text-2xl font-bold tracking-tight">
              {nome}
            </h2>

            <Card className="gap-0 rounded-xl border-border bg-muted/50 py-0">
              <CardHeader className="border-b px-4 py-3 text-left [.border-b]:pb-3">
                <CardTitle className="text-sm font-semibold text-muted-foreground">
                  Dados pessoais
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0 px-4 py-2.5">
                <dl className="grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-3">
                  <div className="space-y-1">
                    <dt className="leading-tight text-muted-foreground">CPF</dt>
                    <dd className="flex h-7 items-center gap-2 leading-none font-medium">
                      <CpfTexto cpf={data.person.cpf} />
                      {data.person.cpf && (
                        <CopiarCpfButton
                          cpf={data.person.cpf}
                          className="size-7"
                        />
                      )}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="leading-tight text-muted-foreground">
                      Telefone
                    </dt>
                    <dd className="flex h-7 items-center gap-2 leading-none font-medium">
                      <span className="truncate">
                        {textoOuNaoInformado(data.person.phone)}
                      </span>
                      {data.person.phone.trim() && (
                        <CopiarTextoButton
                          value={data.person.phone.trim()}
                          label="Copiar telefone"
                          successMessage="Telefone copiado."
                          errorMessage="Não foi possível copiar o telefone."
                          className="size-7"
                        />
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <dt className="leading-tight text-muted-foreground">
                      E-mail
                    </dt>
                    <dd className="flex h-7 min-w-0 items-center gap-2 leading-none font-medium">
                      <span className="truncate">
                        {textoOuNaoInformado(data.person.email)}
                      </span>
                      {data.person.email.trim() && (
                        <CopiarTextoButton
                          value={data.person.email.trim()}
                          label="Copiar e-mail"
                          successMessage="E-mail copiado."
                          errorMessage="Não foi possível copiar o e-mail."
                          className="size-7"
                        />
                      )}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            <section className="space-y-3" aria-label="Equipamentos vinculados">
              <h3 className="text-lg font-semibold">
                Equipamentos vinculados ({data.vehicles.length})
              </h3>
              {data.vehicles.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum equipamento vinculado.
                </p>
              ) : (
                <ul className="space-y-4">
                  {data.vehicles.map(vehicle => (
                    <li key={vehicle.id}>
                      <EquipamentoCard
                        vehicle={vehicle}
                        destacado={destacado === idDoEquipamento(vehicle.id)}
                        onErroDeCarga={renovarArquivos}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </ContentLayout>
  )
}

function Indisponivel({ message }: { message: string }) {
  return (
    <div className="space-y-4 rounded-md border p-6" role="alert">
      <p className="text-muted-foreground">{message}</p>
    </div>
  )
}
