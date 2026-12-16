import { ProtectedRoute } from '@/components/auth/protected-route'
import { isCadmicroEnabled } from '@/lib/feature-flags'
import { CADMICRO_ROLES } from '@/types/heimdall-roles'
import { notFound } from 'next/navigation'

// A flag é lida a cada requisição: nunca pode congelar no build
export const dynamic = 'force-dynamic'

/**
 * CadMicro: consulta de cadastro de equipamentos para a fiscalização da SEOP.
 * Com a flag FEATURE_CADMICRO desligada o middleware já responde 404 às páginas;
 * o `notFound()` aqui é a segunda barreira (o prefetch que o middleware não
 * casa). O papel é conferido pelo middleware e, de novo, pelo ProtectedRoute.
 */
export default function CadmicroLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (!isCadmicroEnabled()) {
    notFound()
  }
  return (
    <ProtectedRoute requiredRoles={[...CADMICRO_ROLES]}>
      {children}
    </ProtectedRoute>
  )
}
