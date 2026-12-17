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

| `FEATURE_CADMICRO` | `isCadmicroEnabled()` | Some o grupo "CadMicro" do menu e o redirecionamento da home (`/` → `/cadmicro`) de quem só tem `cadmicro:*`; `/cadmicro` e `/cadmicro/{cpf}` → 404 (middleware, depois do RBAC, via `isPageDisabledByFeatureFlag()`, que não pega `/cadmicroX`; o `notFound()` no `layout.tsx` é a segunda barreira); `GET /api/cadmicro/pessoas/[cpf]` e `/api/cadmicro/equipamentos` → 404 no handler, antes de chamar o RMI. Vale para todos os papéis, inclusive admins | `true` em staging; `false` em produção até a liberação |

Regras para flag nova:

- Leia só em código de servidor (Route Handler, Server Component, layout) e em renderização dinâmica (`export const dynamic = 'force-dynamic'` no segmento ou `await connection()`), senão o valor congela no build.
- Nunca leia `process.env.FEATURE_*` nem importe `@/lib/feature-flags` (fora `import type`) em componente `'use client'`: o valor chega ao client pelo `FeatureFlagsProvider` (`src/contexts/feature-flags-context.tsx`), alimentado por `getRuntimeFeatureFlags()` no layout `(private)/(app)/layout.tsx`. Fora do provider, tudo fica desligado.
- Página desligada: o 404 sai do middleware (`isPageDisabledByFeatureFlag()`), não do `notFound()` (que já chega em streaming, com status 200) nem de rewrite para `/_not-found` (o middleware roda de novo no caminho reescrito e o RBAC nega rota sem regra).
- A flag **soma-se** ao RBAC (`ROUTE_PERMISSIONS` / `API_ROUTE_PERMISSIONS`), nunca o substitui: o middleware recusa quem não tem o papel antes da checagem da flag.
- A variável é criada no Infisical (staging e produção) por quem administra os segredos; este repo não define o valor.

## CadMicro (fiscalização SEOP)

Consulta **somente leitura** de cadastro de equipamentos (micromobilidade) para agentes da SEOP, usada no celular (projetar a 360 px, alvos de toque de 44 px).

- **Entrada e menu:** quem só tem `cadmicro:admin` ou `cadmicro:editor` vê só "CadMicro" e "Minha conta". O Dashboard some da sidebar e do menu do avatar (`hasDashboardInMenu`, `src/lib/dashboard-visibility.ts`) e o middleware redireciona a home `/` para `/cadmicro` com 307 (`getCadmicroHomeRedirect`), com os papéis que ele já tem do `/users/me`. Só com `FEATURE_CADMICRO` ligada: desligada, a home abre normal para todos. Heimdall fora do ar já cai em `/unauthorized`, como em qualquer rota. A rota `/` continua aberta a esses papéis em `ROUTE_PERMISSIONS` (o login sempre termina nela). Não faça esse redirect com `redirect()` na página: no streaming ele sai como 200 com o redirect no payload e ainda consulta o Heimdall de novo. `admin`, `superadmin` e quem soma `cadmicro:*` a outro papel continuam vendo o Dashboard.
- **Busca exata:** CPF completo e válido, ou nº de série completo (4 a 40 caracteres: letras, dígitos e hífen). Sem busca parcial e sem debounce: dispara no botão ou no Enter. A busca confirmada vive na URL (`?modo=&cpf=&serie=`).
- **Tipos e regras puras:** `src/types/cadmicro.ts` (tipos estritos e conversores do retorno do Orval, cujos campos são todos opcionais), `src/lib/cadmicro-params.ts` (CPF, série, modo), `src/lib/cadmicro-files.ts` (validação das URLs do GCS), `src/lib/cadmicro-format.ts` (textos).
- **Arquivos:** o RMI devolve a URL estável do objeto; o BFF só assina (V4, `read`, 15 min, `src/lib/cadmicro-gcs.ts`) a URL que passa em `parseCadmicroFileUrl` (host `storage.googleapis.com`, bucket `GCS_BUCKET_NAME`, `mobilidade/<cpf do dono>/<serial|vehicle|invoice>/<uuid>.<png|jpg|pdf>`). A URL crua nunca vai ao navegador; sem credenciais do GCS os arquivos aparecem como indisponíveis.
- **Arquivos na tela (detalhe):** imagem abre no visualizador do portal com `react-photo-view` (um `PhotoProvider` por equipamento: zoom por pinça e passar entre as imagens) e PDF abre num dialog com `react-pdf` (`pdf-preview-dialog.tsx`, que carrega `pdf-document-viewer.tsx` com `next/dynamic` e `ssr: false`: o `pdfjs-dist` usa `DOMMatrix` ao ser importado e quebra o SSR). No celular os arquivos empilham em linhas (miniatura de 64 px, a linha toda é o alvo de toque); de `sm` em diante são 3 colunas de miniaturas. O worker do pdf.js vem de `public/pdf.worker.min.mjs`, copiado por `scripts/copy-pdfjs-worker.mjs` no `predev` e no `prebuild` (arquivo gerado, no `.gitignore`; **não** no `postinstall`, porque o estágio `deps` do Dockerfile só copia o `package.json`) e excluído do middleware no `matcher`. `next.config.ts` tem `transpilePackages: ['react-pdf', 'pdfjs-dist']`. O pdf.js usa `isEvalSupported: false` (a CSP não tem `unsafe-eval`), sem camada de texto nem de anotações.
- **Proxy de PDF (`POST /api/cadmicro/arquivos`):** o pdf.js baixa por `fetch` e o CORS do bucket não está liberado para o portal, então o navegador manda no corpo a URL assinada que o BFF emitiu e o servidor baixa os bytes (`src/lib/cadmicro-proxy.ts`). Só aceita: `https`, host exato `storage.googleapis.com`, o bucket do portal, `mobilidade/<cpf>/<tipo>/<uuid>.pdf` em forma canônica, exatamente os 6 parâmetros `X-Goog-*`, credencial da `GCS_CLIENT_EMAIL` do portal, validade de até 15 min e não vencida. Sem redirect (`redirect: 'manual'`), timeout, no máximo 7 MB, só `%PDF-`, `no-store`, flag e RBAC (`CADMICRO_ROLES`), sem URL nem CPF em log. O host fixo impede que o corpo escolha para onde o servidor faz a requisição (SSRF).
- **Cache no navegador (TanStack Query, `src/hooks/use-cadmicro.ts` e `src/lib/cadmicro-cache.ts`):** `pessoaQueryOptions` e `serieQueryOptions` (`queryOptions`, com `skipToken` quando o CPF ou o nº de série não é válido) definem chave, tempos e nova tentativa num lugar só, para o `useQuery` e o `queryClient.fetchQuery` usarem o mesmo cache. Pessoa: `staleTime` e `gcTime` de 10 min (abaixo dos 15 min das URLs assinadas); nº de série: 2 min, com a chave normalizada (`ab-123` = `AB123`). O 404 "sem equipamento" é dado em cache (`null`), não erro. "Pesquisar" de novo usa o cache e só atualiza depois do `staleTime`. Imagem que não carrega só pede URLs novas se os dados têm 12 min ou mais, no máximo uma vez por minuto. Nova tentativa: uma, só para erro de rede ou 5xx. Cada consulta ao RMI é uma leitura auditada, por isso o cache serve para não repetir a chamada, com tempos curtos.
- **O que não fazer com esse cache:** nada de `use cache`/`unstable_cache` nem cache compartilhado no servidor (dado pessoal, por usuário, e esconderia leituras da auditoria); nada de persistir em `localStorage`/`sessionStorage`; nada de `prefetchQuery` ao tocar em "Ver mais" nem de `HydrationBoundary` (leria e auditaria pessoas que o agente não abriu). O teste `src/hooks/__tests__/use-cadmicro-cache.test.ts` trava isso.
- **Logs:** nunca CPF, nº de série, URL ou corpo de resposta; mensagem fixa e, no máximo, status ou nome do erro (`src/app/api/cadmicro/__tests__/route-logs.test.ts`). Respostas com `Cache-Control: no-store`.
- **Alerta de nº de série duplicado:** é um indício a conferir (revenda sem baixa, erro de digitação ou possível furto), nunca prova.
- **Backend:** rotas `GET /v1/mobilidade/inspection/people/{cpf}` e `/vehicles?serial_number=` do [app-rmi](https://github.com/prefeitura-rio/app-rmi); o RMI confere o papel no Heimdall e audita cada leitura. Dependências de infra (Heimdall, gateway, IAM do GCS, backfill) estão na Fase B do plano.

## Docs de domínio

- Cursos / API: [`../README_API_CURSOS.md`](../README_API_CURSOS.md), [`../API_INTEGRATION.md`](../API_INTEGRATION.md)
- TipTap: [`../tiptap-markdown-implementation.md`](../tiptap-markdown-implementation.md)
- Upload GCS: [`../image-upload-gcs.md`](../image-upload-gcs.md)
- Schedules / status: docs `gorio-*` e `refactor-course-status-*` em `docs/`
- RBAC: [`../../HEIMDALL_RBAC.md`](../../HEIMDALL_RBAC.md)
