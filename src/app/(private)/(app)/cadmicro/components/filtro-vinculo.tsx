'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  CADMICRO_VINCULOS,
  CADMICRO_VINCULO_LABELS,
  type CadmicroVinculo,
  parseVinculo,
} from '@/lib/cadmicro-params'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

interface FiltroVinculoProps {
  value: CadmicroVinculo
  onChange: (value: CadmicroVinculo) => void
}

/**
 * Botão "Filtro" e painel "Vínculo com equipamento" (Todos, Proprietário,
 * Condutor). No celular abre de baixo, com áreas de toque de 44 px.
 */
export function FiltroVinculo({ value, onChange }: FiltroVinculoProps) {
  const [aberto, setAberto] = useState(false)
  const [rascunho, setRascunho] = useState<CadmicroVinculo>(value)

  function handleOpenChange(open: boolean) {
    // Reabre sempre no valor aplicado, sem sobras de uma escolha não confirmada
    if (open) setRascunho(value)
    setAberto(open)
  }

  function aplicar() {
    onChange(rascunho)
    setAberto(false)
  }

  return (
    <Sheet open={aberto} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full sm:w-auto"
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filtro
          {value !== 'todos' && (
            <Badge variant="secondary">{CADMICRO_VINCULO_LABELS[value]}</Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-dvh overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Vínculo com equipamento</SheetTitle>
          <SheetDescription>
            Mostra só os equipamentos em que a pessoa tem o vínculo escolhido.
          </SheetDescription>
        </SheetHeader>
        <RadioGroup
          value={rascunho}
          onValueChange={next => setRascunho(parseVinculo(next))}
          className="gap-1 px-4"
          aria-label="Vínculo com equipamento"
        >
          {CADMICRO_VINCULOS.map(vinculo => (
            <Label
              key={vinculo}
              htmlFor={`vinculo-${vinculo}`}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-base"
            >
              <RadioGroupItem id={`vinculo-${vinculo}`} value={vinculo} />
              {CADMICRO_VINCULO_LABELS[vinculo]}
            </Label>
          ))}
        </RadioGroup>
        <SheetFooter>
          <Button type="button" className="h-11 w-full" onClick={aplicar}>
            Aplicar
          </Button>
          <SheetClose asChild>
            <Button type="button" variant="outline" className="h-11 w-full">
              Cancelar
            </Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
