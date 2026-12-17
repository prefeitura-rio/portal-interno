'use client'

import { Button } from '@/components/ui/button'
import { mailHref, nomeDoContato, telHref } from '@/lib/cadmicro-format'
import { NAO_INFORMADO } from '@/lib/cadmicro-format'
import { formatCPF } from '@/lib/cpf-validator'
import { cn } from '@/lib/utils'
import type { CadmicroContato } from '@/types/cadmicro'
import { Check, Copy, Mail, Phone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

/** Telefone como link `tel:` (um toque liga, no celular do agente). */
export function TelefoneLink({
  phone,
  className,
}: {
  phone: string
  className?: string
}) {
  const href = telHref(phone)
  if (!href) return <span>{phone.trim() || NAO_INFORMADO}</span>
  return (
    <a
      href={href}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 text-primary underline-offset-4 hover:underline',
        className
      )}
    >
      <Phone className="size-4 shrink-0" aria-hidden />
      {phone.trim()}
    </a>
  )
}

export function EmailLink({
  email,
  className,
}: {
  email: string
  className?: string
}) {
  const href = mailHref(email)
  if (!href) return <span>{email.trim() || NAO_INFORMADO}</span>
  return (
    <a
      href={href}
      className={cn(
        'inline-flex min-h-11 max-w-full items-center gap-2 text-primary underline-offset-4 hover:underline',
        className
      )}
    >
      <Mail className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{email.trim()}</span>
    </a>
  )
}

export function CpfTexto({ cpf }: { cpf: string }) {
  return <span>{cpf.trim() ? formatCPF(cpf) : NAO_INFORMADO}</span>
}

/**
 * Copia um texto. O valor nunca aparece no aviso (toast) nem em log.
 */
export function CopiarTextoButton({
  value,
  label,
  successMessage,
  errorMessage = 'Não foi possível copiar.',
  className,
}: {
  value: string
  label: string
  successMessage: string
  errorMessage?: string
  className?: string
}) {
  const [copiado, setCopiado] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  async function copiar() {
    try {
      await navigator.clipboard.writeText(value)
      setCopiado(true)
      toast.success(successMessage)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopiado(false), 2000)
    } catch {
      toast.error(errorMessage)
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className={cn('size-11 shrink-0', className)}
      onClick={copiar}
      aria-label={label}
    >
      {copiado ? (
        <Check className="size-4" aria-hidden />
      ) : (
        <Copy className="size-4" aria-hidden />
      )}
    </Button>
  )
}

/** Copia o CPF. O valor nunca aparece no aviso (toast) nem em log. */
export function CopiarCpfButton({
  cpf,
  className,
}: {
  cpf: string
  className?: string
}) {
  return (
    <CopiarTextoButton
      value={cpf}
      label="Copiar CPF"
      successMessage="CPF copiado."
      errorMessage="Não foi possível copiar o CPF."
      className={className}
    />
  )
}

/** Bloco com nome, CPF, telefone e e-mail de um contato (condutor ou proprietário). */
export function ContatoInfo({ contact }: { contact: CadmicroContato }) {
  return (
    <div className="space-y-1 rounded-md border p-3">
      <p className="font-medium">{nomeDoContato(contact)}</p>
      <dl className="space-y-1 text-sm">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">CPF</dt>
          <dd>
            <CpfTexto cpf={contact.cpf} />
          </dd>
        </div>
        <div className="flex flex-wrap items-center gap-x-2">
          <dt className="text-muted-foreground">Telefone</dt>
          <dd>
            <TelefoneLink phone={contact.phone} />
          </dd>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <dt className="text-muted-foreground">E-mail</dt>
          <dd className="min-w-0">
            <EmailLink email={contact.email} />
          </dd>
        </div>
      </dl>
    </div>
  )
}
