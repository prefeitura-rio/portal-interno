import { ContentLayout } from '@/components/admin-panel/content-layout'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Suspense } from 'react'
import { ConsultaCadmicro } from './components/consulta-cadmicro'

export default function CadmicroPage() {
  return (
    <ContentLayout title="CadMicro - consulta de cadastro">
      <div className="space-y-4">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>CadMicro</BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>
                Consulta de cadastro de equipamento
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div>
          <h2 className="text-2xl font-bold tracking-tight">
            CadMicro - consulta de cadastro
          </h2>
          <p className="text-muted-foreground">
            Pesquise pelo CPF ou pelo número de série para localizar pessoas e
            os equipamentos vinculados a elas.
          </p>
        </div>

        {/* O estado da busca fica na URL: useSearchParams exige um Suspense */}
        <Suspense>
          <ConsultaCadmicro />
        </Suspense>
      </div>
    </ContentLayout>
  )
}
