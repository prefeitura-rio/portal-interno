'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { pessoaQueryOptions, serieQueryOptions } from '@/hooks/use-cadmicro'
import {
  CADMICRO_MODOS,
  CADMICRO_SERIAL_MAX_LENGTH,
  type CadmicroModo,
  parseCpf,
  parseModo,
  parseSerialNumber,
  sanitizeSerialInput,
} from '@/lib/cadmicro-params'
import { cleanCPF, formatCPF } from '@/lib/cpf-validator'
import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useEffect, useState } from 'react'
import { ResultadoPessoa } from './resultado-pessoa'
import { ResultadoSerie } from './resultado-serie'

const TEXTO_INICIAL =
  'Digite o CPF completo ou o número de série e pesquise para ver os resultados.'

/**
 * Busca do CadMicro: por CPF completo e válido, ou por nº de série completo.
 * Sem busca parcial e sem debounce: só dispara no botão "Pesquisar" ou no
 * Enter. A busca confirmada vive na URL (`?modo=&cpf=&serie=`), para o
 * voltar do detalhe não perdê-la. A atualização da URL é rasa (sem ida ao
 * servidor): o CPF digitado não passa por nenhum log de requisição de página.
 */
export function ConsultaCadmicro() {
  const queryClient = useQueryClient()
  const [params, setParams] = useQueryStates({
    modo: parseAsStringLiteral(CADMICRO_MODOS).withDefault('cpf'),
    cpf: parseAsString.withDefault(''),
    serie: parseAsString.withDefault(''),
  })

  const cpfConfirmado = parseCpf(params.cpf)
  const serieConfirmada = parseSerialNumber(params.serie)

  const [cpfInput, setCpfInput] = useState(() => formatCpfInput(params.cpf))
  const [serieInput, setSerieInput] = useState(() =>
    sanitizeSerialInput(params.serie)
  )
  const [cpfErro, setCpfErro] = useState<string | null>(null)
  const [serieErro, setSerieErro] = useState<string | null>(null)

  // O voltar/avançar do navegador troca a busca confirmada: o campo acompanha
  useEffect(() => {
    setCpfInput(formatCpfInput(params.cpf))
    setCpfErro(null)
  }, [params.cpf])
  useEffect(() => {
    setSerieInput(sanitizeSerialInput(params.serie))
    setSerieErro(null)
  }, [params.serie])

  function pesquisarCpf(event: React.FormEvent) {
    event.preventDefault()
    if (!cpfInput.trim()) {
      setCpfErro('Informe o CPF.')
      return
    }
    const digits = parseCpf(cpfInput)
    if (!digits) {
      setCpfErro('CPF incompleto ou inválido. Informe os 11 dígitos.')
      return
    }
    setCpfErro(null)
    if (digits === cpfConfirmado) {
      // Mesma busca de novo: usa o cache enquanto vale e só então atualiza
      // (cada consulta ao RMI é uma leitura na auditoria)
      void queryClient.fetchQuery(pessoaQueryOptions(digits)).catch(() => {})
      return
    }
    void setParams({ modo: 'cpf', cpf: digits }, { history: 'push' })
  }

  function pesquisarSerie(event: React.FormEvent) {
    event.preventDefault()
    if (!serieInput.trim()) {
      setSerieErro('Informe o número de série.')
      return
    }
    const serial = parseSerialNumber(serieInput)
    if (!serial) {
      setSerieErro(
        'Número de série incompleto ou inválido. Use de 4 a 40 letras, números ou hífen.'
      )
      return
    }
    setSerieErro(null)
    if (serial === serieConfirmada) {
      void queryClient.fetchQuery(serieQueryOptions(serial)).catch(() => {})
      return
    }
    void setParams({ modo: 'serie', serie: serial }, { history: 'push' })
  }

  function trocarModo(next: string) {
    void setParams({ modo: parseModo(next) }, { history: 'replace' })
  }

  return (
    <div className="space-y-6">
      <Tabs value={params.modo} onValueChange={trocarModo} className="gap-4">
        <TabsList className="grid h-13 w-full grid-cols-2 sm:max-w-sm">
          <TabsTrigger value="cpf" className="h-11 text-base sm:text-sm">
            CPF
          </TabsTrigger>
          <TabsTrigger value="serie" className="h-11 text-base sm:text-sm">
            Nº de série
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cpf">
          <form onSubmit={pesquisarCpf} noValidate className="space-y-2">
            <Label htmlFor="cadmicro-cpf">CPF</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="cadmicro-cpf"
                name="cpf"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="search"
                placeholder="Pesquisar por CPF"
                className="h-11 sm:max-w-xs sm:flex-1"
                value={cpfInput}
                onChange={event => {
                  setCpfInput(formatCpfInput(event.target.value))
                  setCpfErro(null)
                }}
                aria-invalid={cpfErro ? true : undefined}
                aria-describedby={cpfErro ? 'cadmicro-cpf-erro' : undefined}
              />
              <Button type="submit" className="h-11 w-full sm:w-auto">
                <Search className="size-4" aria-hidden />
                Pesquisar
              </Button>
            </div>
            {cpfErro && (
              <p
                id="cadmicro-cpf-erro"
                role="alert"
                className="text-sm text-destructive"
              >
                {cpfErro}
              </p>
            )}
          </form>
        </TabsContent>

        <TabsContent value="serie">
          <form onSubmit={pesquisarSerie} noValidate className="space-y-2">
            <Label htmlFor="cadmicro-serie">Nº de série</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="cadmicro-serie"
                name="serie"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                maxLength={CADMICRO_SERIAL_MAX_LENGTH}
                placeholder="Pesquisar por nº de série"
                className="h-11 sm:max-w-xs sm:flex-1"
                value={serieInput}
                onChange={event => {
                  setSerieInput(sanitizeSerialInput(event.target.value))
                  setSerieErro(null)
                }}
                aria-invalid={serieErro ? true : undefined}
                aria-describedby={serieErro ? 'cadmicro-serie-erro' : undefined}
              />
              <Button type="submit" className="h-11 w-full sm:w-auto">
                <Search className="size-4" aria-hidden />
                Pesquisar
              </Button>
            </div>
            {serieErro && (
              <p
                id="cadmicro-serie-erro"
                role="alert"
                className="text-sm text-destructive"
              >
                {serieErro}
              </p>
            )}
          </form>
        </TabsContent>
      </Tabs>

      <div aria-live="polite">{resultado(params.modo)}</div>
    </div>
  )

  function resultado(modo: CadmicroModo) {
    if (modo === 'cpf' && cpfConfirmado) {
      return <ResultadoPessoa cpf={cpfConfirmado} />
    }
    if (modo === 'serie' && serieConfirmada) {
      return <ResultadoSerie serie={serieConfirmada} />
    }
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {TEXTO_INICIAL}
      </p>
    )
  }
}

/** Só dígitos (no máximo 11), com a máscara do CPF. */
function formatCpfInput(value: string): string {
  const digits = cleanCPF(value).slice(0, 11)
  return digits ? formatCPF(digits) : ''
}
