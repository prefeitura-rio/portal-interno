# 04 — Domínios e feature flags

## Domínios principais

| Domínio | Rotas âncora | Código / client |
|---------|--------------|-----------------|
| Capacitação (cursos) | `/gorio/courses`, `/new`, `/course/[course-id]`, `/dashboard` (Casa Civil e admins; **feature flag runtime**) | `gorio/`, `http-gorio/`, BFF courses |
| Empregabilidade | `/gorio/empregabilidade`, `/new`, `/[id]`, `/empresas`, `/empresas/[cnpj]` | `http-gorio/`, BFF empregabilidade |
| Banco de currículos | `/gorio/banco-curriculos`, `/[cpf]` | `http-gorio/empregabilidade-banco-curriculos`, BFF `api/empregabilidade/banco-curriculos`; papéis `go:curriculos:*` |
| CadMicro | `/cadmicro`, `/cadmicro/[cpf]` | `http-rmi/mobilidade` (`getMobilidadeInspection*`), BFF `api/cadmicro/{pessoas/[cpf],equipamentos}`, UI mobile first em `cadmicro/`; papéis `admin`, `superadmin`, `cadmicro:*`; **feature flag** `FEATURE_CADMICRO`; plano em [`../cadmicro-plano-implementacao.md`](../cadmicro-plano-implementacao.md) |
| MEI | `/gorio/oportunidades-mei`, `/new`, `/oportunidade-mei/[id]` | `http-gorio/`; papéis admin/go:admin; **feature flag** |
| Serviços municipais | `/servicos-municipais/servicos`, `/new`, `/servico/[id]` | `http-busca-search/`, BFF services |
| Heimdall admin | `/heimdall`, `/usuarios`, `/grupos`, `/papeis`, `/acoes`, `/mapeamentos`, … | `http-heimdall/` |
| Superadmin | `/superadmin/vinculos-secretaria/*` | papéis elevados |
| Conta / home | `/account`, `/` | dashboard |

Menu: `src/lib/menu-list.ts`. Permissões: `src/lib/route-permissions.ts`.

## Feature flag MEI

Em `src/middleware.ts`: quando `NEXT_PUBLIC_FEATURE_FLAG === 'true'`, rotas com `oportunidades-mei` são **bloqueadas**.

Atenção: o nome da env é genérico; o efeito atual é **bloquear MEI** quando `'true'` — não tratar como “liga tudo”.

É flag de **build** (`NEXT_PUBLIC_*` é embutida no bundle no `next build`): trocar o valor exige novo build.

## Feature flags de runtime (server-side)

Helpers em `src/lib/feature-flags.ts`, no padrão do superapp: `process.env.NOME === 'true'`, lidos **só no servidor** e **seguros por padrão** (ausente, vazio ou qualquer valor diferente de `'true'` = desligado). As variáveis vêm do Secret do pod (Infisical, com `secrets.infisical.com/auto-reload` em `k8s/*/resources.yaml`): trocar o valor no Infisical surte efeito no reinício automático dos pods, **sem novo build** nem mudança no Dockerfile.

| Variável | Helper | Efeito quando desligada | Valores |
|----------|--------|-------------------------|---------|
| `FEATURE_COURSES_DASHBOARD` | `isCoursesDashboardEnabled()` | Some o item "Dashboard" de Capacitação no menu; `/gorio/courses/dashboard` → 404 (no `src/middleware.ts`, depois do RBAC, via `isPageDisabledByFeatureFlag()`; o `notFound()` no `layout.tsx` da rota é a segunda barreira, para o prefetch que o middleware não casa); `GET /api/courses/dashboard` → 404, sem chamar a API. Vale para todos os papéis, inclusive admins | `true` em staging; `false` em produção até a homologação da Casa Civil |

| `FEATURE_CADMICRO` | `isCadmicroEnabled()` | Some o grupo "CadMicro" do menu; `/cadmicro` e `/cadmicro/{cpf}` → 404 (middleware, depois do RBAC, via `isPageDisabledByFeatureFlag()`, que não pega `/cadmicroX`; o `notFound()` no `layout.tsx` é a segunda barreira); `GET /api/cadmicro/pessoas/[cpf]` e `/api/cadmicro/equipamentos` → 404 no handler, antes de chamar o RMI. Vale para todos os papéis, inclusive admins | `true` em staging; `false` em produção até a liberação |

Regras para flag nova:

- Leia só em código de servidor (Route Handler, Server Component, layout) e em renderização dinâmica (`export const dynamic = 'force-dynamic'` no segmento ou `await connection()`), senão o valor congela no build.
- Nunca leia `process.env.FEATURE_*` nem importe `@/lib/feature-flags` (fora `import type`) em componente `'use client'`: o valor chega ao client pelo `FeatureFlagsProvider` (`src/contexts/feature-flags-context.tsx`), alimentado por `getRuntimeFeatureFlags()` no layout `(private)/(app)/layout.tsx`. Fora do provider, tudo fica desligado.
- Página desligada: o 404 sai do middleware (`isPageDisabledByFeatureFlag()`), não do `notFound()` (que já chega em streaming, com status 200) nem de rewrite para `/_not-found` (o middleware roda de novo no caminho reescrito e o RBAC nega rota sem regra).
- A flag **soma-se** ao RBAC (`ROUTE_PERMISSIONS` / `API_ROUTE_PERMISSIONS`), nunca o substitui: o middleware recusa quem não tem o papel antes da checagem da flag.
- A variável é criada no Infisical (staging e produção) por quem administra os segredos; este repo não define o valor.

## CadMicro (fiscalização SEOP)

Consulta **somente leitura** de cadastro de equipamentos (micromobilidade) para agentes da SEOP, usada no celular (projetar a 360 px, alvos de toque de 44 px).

- **Busca exata:** CPF completo e válido, ou nº de série completo (4 a 40 caracteres: letras, dígitos e hífen). Sem busca parcial e sem debounce: dispara no botão ou no Enter. A busca confirmada vive na URL (`?modo=&cpf=&serie=&vinculo=`).
- **Tipos e regras puras:** `src/types/cadmicro.ts` (tipos estritos e conversores do retorno do Orval, cujos campos são todos opcionais), `src/lib/cadmicro-params.ts` (CPF, série, vínculo), `src/lib/cadmicro-files.ts` (validação das URLs do GCS), `src/lib/cadmicro-format.ts` (textos).
- **Arquivos:** o RMI devolve a URL estável do objeto; o BFF só assina (V4, `read`, 15 min, `src/lib/cadmicro-gcs.ts`) a URL que passa em `parseCadmicroFileUrl` (host `storage.googleapis.com`, bucket `GCS_BUCKET_NAME`, `mobilidade/<cpf do dono>/<serial|vehicle|invoice>/<uuid>.<png|jpg|pdf>`). A URL crua nunca vai ao navegador; sem credenciais do GCS os arquivos aparecem como indisponíveis.
- **Logs:** nunca CPF, nº de série, URL ou corpo de resposta; mensagem fixa e, no máximo, status ou nome do erro (`src/app/api/cadmicro/__tests__/route-logs.test.ts`). Respostas com `Cache-Control: no-store`.
- **Alerta de nº de série duplicado:** é um indício a conferir (revenda sem baixa, erro de digitação ou possível furto), nunca prova.
- **Backend:** rotas `GET /v1/mobilidade/inspection/people/{cpf}` e `/vehicles?serial_number=` do [app-rmi](https://github.com/prefeitura-rio/app-rmi); o RMI confere o papel no Heimdall e audita cada leitura. Dependências de infra (Heimdall, gateway, IAM do GCS, backfill) estão na Fase B do plano.

## Docs de domínio

- Cursos / API: [`../README_API_CURSOS.md`](../README_API_CURSOS.md), [`../API_INTEGRATION.md`](../API_INTEGRATION.md)
- TipTap: [`../tiptap-markdown-implementation.md`](../tiptap-markdown-implementation.md)
- Upload GCS: [`../image-upload-gcs.md`](../image-upload-gcs.md)
- Schedules / status: docs `gorio-*` e `refactor-course-status-*` em `docs/`
- RBAC: [`../../HEIMDALL_RBAC.md`](../../HEIMDALL_RBAC.md)
