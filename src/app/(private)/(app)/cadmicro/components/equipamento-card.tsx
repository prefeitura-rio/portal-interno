'use client'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  CADMICRO_ROLE_LABELS,
  apelidoDoEquipamento,
  hrefDaBuscaPorSerie,
  idDoEquipamento,
  rotuloDoSeloDeAlerta,
  textoOuNaoInformado,
  tituloDoEquipamento,
  vehicleTypeLabel,
} from '@/lib/cadmicro-format'
import { cn } from '@/lib/utils'
import type { CadmicroAlertLevel, CadmicroVeiculo } from '@/types/cadmicro'
import { AlertTriangle } from 'lucide-react'
import Link from 'next/link'
import { PhotoProvider } from 'react-photo-view'
import { ArquivoPreview } from './arquivo-preview'
import { ContatoInfo } from './contato-info'

const SELO_CLASSES: Record<CadmicroAlertLevel, string> = {
  high: 'border-destructive/40 bg-destructive/10 text-destructive',
  medium: 'border-warning/50 bg-warning/10 text-warning-foreground',
  info: 'border-info/40 bg-info/10 text-info-foreground',
  none: '',
}

interface EquipamentoCardProps {
  vehicle: CadmicroVeiculo
  /** Destaca o equipamento quando a página abriu na âncora dele. */
  destacado: boolean
  onErroDeCarga: () => void
}

export function EquipamentoCard({
  vehicle,
  destacado,
  onErroDeCarga,
}: EquipamentoCardProps) {
  const titulo = tituloDoEquipamento(vehicle)
  const apelido = apelidoDoEquipamento(vehicle)
  const selo = rotuloDoSeloDeAlerta(vehicle.serialAlert.level)
  const alt = (arquivo: string) => `${arquivo} do equipamento ${titulo}`

  return (
    <Card
      id={idDoEquipamento(vehicle.id)}
      className={cn(
        'gap-0 scroll-mt-20 rounded-xl border-border bg-muted/50 py-0',
        destacado && 'ring-2 ring-ring'
      )}
    >
      <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-[min(100%,12rem)] flex-1">
            <CardTitle className="break-words text-lg">{titulo}</CardTitle>
            {apelido && (
              <p className="break-words text-sm text-muted-foreground">
                {apelido}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="rounded-full border-border/30 bg-muted text-foreground">
              {CADMICRO_ROLE_LABELS[vehicle.role]}
            </Badge>
            {selo && vehicle.serialNumber && (
              <Link
                href={hrefDaBuscaPorSerie(vehicle.serialNumber)}
                className="inline-flex min-h-11 items-center"
                aria-label={`${selo}. Ver cadastros com este nº de série`}
              >
                <Badge className={cn(SELO_CLASSES[vehicle.serialAlert.level])}>
                  <AlertTriangle aria-hidden />
                  {selo}
                </Badge>
              </Link>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 px-4 py-4">
        <section className="space-y-3" aria-label="Identificação">
          <h4 className="text-sm font-semibold">Identificação</h4>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <Dado rotulo="Tipo" valor={vehicleTypeLabel(vehicle.vehicleType)} />
            <Dado
              rotulo="Nº de série"
              valor={textoOuNaoInformado(vehicle.serialNumber)}
            />
            <Dado
              rotulo="Nº de registro CadMicro"
              valor={textoOuNaoInformado(vehicle.registrationNumber)}
            />
            <Dado
              rotulo="Marca"
              valor={textoOuNaoInformado(vehicle.brandName)}
            />
            <Dado
              rotulo="Modelo"
              valor={textoOuNaoInformado(vehicle.modelName)}
            />
            <Dado
              rotulo="Cor predominante"
              valor={textoOuNaoInformado(vehicle.color)}
            />
          </dl>
        </section>

        <section className="space-y-3" aria-label="Arquivos enviados">
          <h4 className="text-sm font-semibold">Arquivos enviados</h4>
          {/* Um PhotoProvider por equipamento: passar entre as imagens dele */}
          <PhotoProvider>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <ArquivoPreview
                arquivo={vehicle.files.serial}
                rotulo="Número de série"
                alt={alt('Foto do número de série')}
                textoAusente="Não enviada"
                onErroDeCarga={onErroDeCarga}
              />
              <ArquivoPreview
                arquivo={vehicle.files.invoice}
                rotulo="Nota fiscal"
                alt={alt('Nota fiscal')}
                textoAusente="Sem nota fiscal"
                onErroDeCarga={onErroDeCarga}
              />
              <ArquivoPreview
                arquivo={vehicle.files.vehicle}
                rotulo="Foto do equipamento"
                alt={alt('Foto')}
                textoAusente="Não enviada"
                onErroDeCarga={onErroDeCarga}
              />
            </div>
          </PhotoProvider>
        </section>

        {vehicle.role === 'owner' ? (
          <section className="space-y-3" aria-label="Condutores">
            <h4 className="text-sm font-semibold">Condutores</h4>
            {vehicle.conductors.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum condutor cadastrado.
              </p>
            ) : (
              <ul className="space-y-2">
                {vehicle.conductors.map((conductor, index) => (
                  <li key={`${conductor.cpf}-${index}`}>
                    <ContatoInfo contact={conductor} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section className="space-y-3" aria-label="Proprietário">
            <h4 className="text-sm font-semibold">Proprietário</h4>
            {vehicle.owner ? (
              <ContatoInfo contact={vehicle.owner} />
            ) : (
              <p className="text-sm text-muted-foreground">Não informado</p>
            )}
          </section>
        )}
      </CardContent>
    </Card>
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
