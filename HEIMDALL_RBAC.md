# Sistema RBAC com Heimdall API

Documentação oficial do sistema de controle de acesso baseado em roles (RBAC) integrado com a API Heimdall.

---

## 📋 Índice

1. [Visão Geral](#visão-geral)
2. [Roles Disponíveis](#roles-disponíveis)
3. [Arquitetura](#arquitetura)
4. [Como Funciona](#como-funciona)
5. [Uso em Client Components](#uso-em-client-components)
6. [Uso em Server Components](#uso-em-server-components)
7. [Proteção de Rotas](#proteção-de-rotas)
8. [Adicionando Novos Módulos](#adicionando-novos-módulos)
9. [Exemplos Práticos](#exemplos-práticos)

---

## 🎯 Visão Geral

O sistema utiliza a **API Heimdall** como fonte única de verdade para roles e permissões de usuários. A API é chamada **apenas uma vez** durante o ciclo de vida da aplicação, com um sistema de cache global que compartilha os dados entre todos os componentes.

### Fluxo de Autenticação/Autorização

```
1. Usuário faz login → JWT é armazenado em cookie HTTP-only
2. Middleware valida JWT (expiração) e roles via Heimdall API
3. Aplicação client-side chama API Heimdall UMA VEZ
4. Cache global compartilha roles entre todos os componentes
5. Roles do Heimdall controlam acesso a módulos e funcionalidades
```

### Princípios Fundamentais

- ✅ **Single Source of Truth**: API Heimdall é a única fonte de roles
- ✅ **Cache Global**: Uma única chamada HTTP para toda a aplicação
- ✅ **Pub/Sub Pattern**: Componentes são notificados quando dados carregam
- ✅ **Server + Client**: Proteção em ambas as camadas

---

## 🔑 Roles Disponíveis

| Role                                      | Descrição                    | Acesso                                           |
| ----------------------------------------- | ---------------------------- | ------------------------------------------------ |
| `admin`                                   | Administrador                 | Acesso total a todos os módulos                  |
| `superadmin`                              | Super Administrador           | Acesso irrestrito a toda a plataforma            |
| `go:admin`                                | Admin GO Rio                  | Módulo GO Rio (Capacitação + Emprego e trabalho) |
| `go:cursos:casa_civil`                    | Casa Civil — curadoria cursos | Aprova/publica/rejeita cursos; edita em qualquer status |
| `go:cursos:editor`                        | Editor de cursos (secretaria) | Cria/edita/duplica/envia p/ revisão; gerencia inscritos; **sem** publicar/aprovar |
| `go:empregabilidade:admin`                | Admin Emprego e Trabalho      | Apenas módulo Emprego e trabalho; publica/pausa/retoma/encerra vagas e aprova candidaturas |
| `go:empregabilidade:editor_sem_curadoria` | Editor sem curadoria          | Apenas módulo Emprego e trabalho; publica/pausa/retoma/encerra vagas e aprova candidaturas (da própria secretaria) |
| `go:empregabilidade:editor_com_curadoria` | Editor com curadoria          | Apenas módulo Emprego e trabalho; cria/edita rascunho e envia p/ aprovação; **sem** publicar/pausar/retomar/encerrar vaga, editar ou excluir vaga publicada/pausada/encerrada, nem aprovar candidatura |
| `go:curriculos:admin`                     | Admin Banco de currículos     | Apenas Banco de currículos (leitura, por ora)    |
| `go:curriculos:editor`                    | Editor Banco de currículos    | Apenas Banco de currículos (leitura, por ora)    |
| `cadmicro:admin`                          | Admin CadMicro                | Apenas CadMicro (consulta de cadastro de equipamentos, só leitura) |
| `cadmicro:editor`                         | Editor CadMicro               | Apenas CadMicro (consulta de cadastro de equipamentos, só leitura); igual ao `cadmicro:admin` por ora |
| `busca:services:admin`                    | Admin Serviços                | Gerencia e aprova serviços municipais            |
| `busca:services:editor`                   | Editor Serviços               | Cria e edita serviços municipais                 |

### Matriz de Acesso

| Módulo/Recurso          | admin | superadmin | go:admin | go:cursos:casa_civil | go:cursos:editor | go:empregab.:admin | go:empregab.:editor_sem | go:empregab.:editor_com | busca:services:admin | busca:services:editor | cadmicro:admin | cadmicro:editor |
| ----------------------- | ----- | ---------- | -------- | -------------------- | ---------------- | ------------------ | ----------------------- | ----------------------- | -------------------- | --------------------- | --------------- | ---------------- |
| Dashboard               | ✅    | ✅         | ✅       | ✅                   | ✅               | ✅                 | ✅                      | ✅                      | ✅                   | ✅                    | ❌ | ❌ |
| GO Rio - Capacitação    | ✅    | ✅         | ✅       | ✅                   | ✅               | ❌                 | ❌                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| Aprovar/Publicar cursos | ✅    | ✅         | ✅       | ✅                   | ❌               | ❌                 | ❌                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| Criar/Editar cursos     | ✅    | ✅         | ✅       | ✅                   | ✅               | ❌                 | ❌                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| Gerenciar inscritos     | ✅    | ✅         | ✅       | ✅                   | ✅               | ❌                 | ❌                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| Emprego e trabalho      | ✅    | ✅         | ✅       | ❌                   | ❌               | ✅                 | ✅                      | ✅                      | ❌                   | ❌                    | ❌ | ❌ |
| Publicar/pausar/retomar/encerrar vagas | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Aprovar candidaturas    | ✅    | ✅         | ✅       | ❌                   | ❌               | ✅                 | ✅                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| Banco de currículos     | ✅    | ✅         | ✅       | ❌                   | ❌               | ❌                 | ❌                      | ❌                      | ❌                   | ❌                    | ❌ | ❌ |
| CadMicro (consulta de cadastro) | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| Serviços Municipais     | ✅    | ✅         | ❌       | ❌                   | ❌               | ❌                 | ❌                      | ❌                      | ✅                   | ✅                    | ❌ | ❌ |
| Aprovar Serviços        | ✅    | ✅         | ❌       | ❌                   | ❌               | ❌                 | ❌                      | ❌                      | ✅                   | ❌                    | ❌ | ❌ |
| Minha Conta             | ✅    | ✅         | ✅       | ✅                   | ✅               | ✅                 | ✅                      | ✅                      | ✅                   | ✅                    | ✅ | ✅ |

As roles `go:empregabilidade:*` têm acesso **somente** ao módulo "Emprego e trabalho" (e Dashboard / Minha conta). Capacitação e Serviços municipais não aparecem no menu e o acesso às rotas é bloqueado.

Dentro do módulo, os privilégios se dividem (DEV-126), na UI e na API: publicar, pausar, retomar (descongelar/reativar) e encerrar vaga, e criar vaga já publicada, exigem um de `EMPREGABILIDADE_VAGA_PUBLISH_ROLES` (admin, superadmin, go:admin, `go:empregabilidade:admin` ou `editor_sem_curadoria`); aprovar candidatura (individual, por status ou em lote) exige um de `EMPREGABILIDADE_APPROVE_CANDIDATURA_ROLES` (admin, superadmin, go:admin, `go:empregabilidade:admin` ou `editor_sem_curadoria`), ambos em `src/types/heimdall-roles.ts`. O `editor_com_curadoria` cria e edita rascunho e envia para aprovação; vaga publicada, pausada ou encerrada é só leitura para ele (não edita, nem os requisitos de idioma, não exclui nem a leva a rascunho ou a aprovação). **Os papéis somam:** quem tem `editor_com_curadoria` junto com um papel que publica (por exemplo `go:empregabilidade:admin`) não tem a restrição de curadoria (`hasEditorComCuradoriaRestrictions` só vale para quem não tem nenhum desses papéis).

As roles `go:curriculos:*` têm acesso **somente** ao Banco de currículos (e Dashboard / Minha conta), só de leitura. Associar um candidato a vagas (botão "Associar a uma vaga" da ficha) exige também uma role de empregabilidade (`go:empregabilidade:admin` ou editor com/sem curadoria) ou um admin total; os editores só associam a vagas da própria secretaria. O acesso ao banco é liberado aos poucos, pessoa a pessoa, independente do módulo de empregabilidade. Na API (app-go-api) essa autorização vale sempre, independente de `RBAC_ENABLED`: o banco lista os currículos de todos os cidadãos.

As roles `cadmicro:*` têm acesso **somente** ao CadMicro (e Minha conta): a consulta de cadastro de equipamentos de micromobilidade para os agentes de fiscalização da SEOP, só de leitura e pensada para o celular. `go:admin` **não** acessa o módulo (o `admin` e o `superadmin` sim). São dados pessoais de terceiros (nome, CPF, contato, fotos): a busca é exata (CPF completo e válido, ou nº de série completo), cada consulta fica na auditoria do app-rmi e as páginas e o BFF (`/api/cadmicro/*`) ficam atrás da flag de runtime `FEATURE_CADMICRO`, que soma-se ao RBAC (desligada: 404 para todos os papéis). O app-rmi confere o papel de novo no Heimdall e falha fechado. Os dois papéis são equivalentes por ora. O Dashboard não aparece para quem só tem `cadmicro:*`, nem na sidebar nem no menu do avatar (`hasDashboardInMenu`, em `src/lib/dashboard-visibility.ts`): o middleware leva a home (`/`) desse perfil direto para `/cadmicro` (307) quando `FEATURE_CADMICRO` está ligada. A rota `/` **continua** aberta a esses papéis em `ROUTE_PERMISSIONS`, porque o login sempre termina nela; sem o papel ali o agente cairia em `/unauthorized`. Quem soma `cadmicro:*` a outro papel (ou é `admin`/`superadmin`) continua vendo o Dashboard.

---

## 🏗️ Arquitetura

### Sistema de Cache Global

O sistema implementa um **cache singleton** que garante que a API Heimdall seja chamada apenas uma vez:

```typescript
// Cache global compartilhado
let cachedUser: HeimdallUser | null = null
let isLoading = false
let loadingPromise: Promise<HeimdallUser | null> | null = null
const subscribers = new Set<(user: HeimdallUser | null) => void>()
```

**Fluxo do Cache:**

1. Primeiro componente solicita dados → Faz chamada HTTP à API
2. Componentes subsequentes → Recebem dados do cache
3. Todos os componentes se inscrevem para atualizações
4. Quando dados chegam → Todos são notificados simultaneamente

### Camadas de Autorização

**1. Middleware (Edge Runtime)**

- ✅ Valida expiração do JWT
- ✅ Faz refresh automático do token
- ✅ Valida roles específicas através da API Heimdall
- ✅ Bloqueia acesso não autorizado baseado em permissões de rota

**2. Application Layer**

- ✅ Client Components: Context + Hooks com cache global
- ✅ Server Components: Funções server-side para buscar roles
- ✅ Layouts: Proteção de seções inteiras
- ✅ Componentes: Controle condicional de UI

### Arquivos Principais

```
src/
├── types/heimdall-roles.ts              # Tipos e helpers de roles
├── app/api/heimdall/user/route.ts       # API route proxy para Heimdall
├── hooks/use-heimdall-user.ts           # Hooks + cache global
├── contexts/heimdall-user-context.tsx   # Context provider centralizado
├── lib/
│   ├── server-auth.ts                   # Helpers server-side
│   ├── route-permissions.ts             # Configuração de permissões
│   ├── middleware-helpers.ts            # Helpers do middleware
│   └── menu-list.ts                     # Configuração do menu
└── middleware.ts                        # Middleware de autenticação + RBAC
```

---

## ⚙️ Como Funciona

### 0. Middleware RBAC (Primeira Camada de Proteção)

```typescript
// src/middleware.ts
export async function middleware(request: NextRequest) {
  const authToken = request.cookies.get('access_token')
  const path = request.nextUrl.pathname

  // 1. Access ausente, vencido ou a menos de 60 s, com refresh JWT ainda
  //    válido: 307 para a mesma URL com os cookies novos. Sessão recusada
  //    pelo Keycloak faz logout SSO. Rede e 5xx não derrubam a sessão.
  const renewal = await evaluateSessionRenewal(request)
  if (renewal.action === 'redirect' || renewal.action === 'dead') {
    return renewal.response
  }

  // 2. Busca roles do usuário via Heimdall API
  const userRoles = await getUserRolesInMiddleware(authToken.value)

  // 3. Verifica se usuário tem acesso à rota
  const hasAccess = hasRouteAccess(path, userRoles)

  // 4. Bloqueia se não tiver permissão
  if (!hasAccess) {
    return handleUnauthorizedUser(...) // Redireciona para /unauthorized
  }

  // 5. Permite acesso
  return NextResponse.next()
}
```

**Fluxo:**
1. Usuário tenta acessar `/servicos-municipais/servicos/new`
2. Middleware valida JWT e busca roles do Heimdall
3. Middleware verifica em `route-permissions.ts` se a role permite acesso
4. Se não permitir, redireciona para `/unauthorized`
5. Se permitir, continua para a página

> **⚠️ Nota de Performance:** O middleware faz uma chamada à API Heimdall em cada request para rotas protegidas. Isso garante permissões sempre atualizadas.

**Rotas de API (BFF, `src/app/api/**`):** o middleware também casa `/api/:path*` e confere os papéis antes do handler, com o mapa `API_ROUTE_PERMISSIONS` de `src/lib/route-permissions.ts` (chave = caminho da pasta da rota, com os segmentos dinâmicos entre colchetes; cada rota repete os papéis da página que a consome; a rota de uma ação que a UI mostra só a parte dos papéis do módulo exige essa parte: aprovar/publicar curso (`courses/[course-id]/approve`, `publish`, `publish-directly` e `courses/publish-directly`) só `COURSES_CASA_CIVIL_ROLES`, e publicar/despublicar/enviar para edição/reverter serviço (`services/[service-id]/publish`, `unpublish`, `send-to-edition`, `rollback`) e destombar (`tombamentos/[tombamento-id]`) só `BUSCA_SERVICES_ADMIN_ROLES`, ambos em `src/types/heimdall-roles.ts`; como o `PUT services/[service-id]` e o `POST services` recebem `status`/`awaiting_approval`, os handlers negam ao Editor publicar, alterar serviço publicado ou em aprovação e criar já publicado; também negam enviar para aprovação serviço fora de edição, excluir serviço (`DELETE services/[service-id]`) e tombar (`POST tombamentos`), via `src/lib/service-curation-guard.ts`; na Empregabilidade, publicar/pausar/retomar/encerrar vaga (`empregabilidade/vagas/[id]/publish`, `freeze`, `unfreeze`, `reactivate`, `discontinue`) e criar já publicada (`empregabilidade/vagas/new`) exigem `EMPREGABILIDADE_VAGA_PUBLISH_ROLES`, e aprovar candidatura (`empregabilidade/candidaturas/[id]/approve`) exige `EMPREGABILIDADE_APPROVE_CANDIDATURA_ROLES`; como `DELETE`/`PUT empregabilidade/vagas/[id]` e `PUT empregabilidade/candidaturas/[id]/status`/`bulk-status` servem também ações dos editores, os handlers negam ao editor com curadoria excluir, editar (inclusive os requisitos de idioma, `empregabilidade/vagas/[id]/idiomas-requisito`) ou levar a rascunho ou a aprovação (`send-to-draft`, `send-to-approval`) vaga publicada, pausada ou encerrada e mudar o status da vaga pelo corpo, e a quem não aprova candidatura (o editor com curadoria sem outro papel que aprove) o status aprovado da candidatura, via `src/lib/empregabilidade-curation-guard.ts`). Sem sessão ou com o token expirado a resposta é `401` em JSON; sem o papel, com o Heimdall indisponível ou numa rota sem regra, `403` (nega por padrão). Só `auth/*` e `health` são públicas; `heimdall/user` e `me/secretarias` exigem só a sessão. As rotas do CadMicro (`cadmicro/pessoas/[cpf]` e `cadmicro/equipamentos`) exigem `CADMICRO_ROLES` e, depois do RBAC, o handler responde `404` com a flag `FEATURE_CADMICRO` desligada. Toda rota nova em `src/app/api` precisa de entrada no mapa (o teste `api-route-permissions.test.ts` falha sem ela).

### 1. Cache Global (Client-Side)

```typescript
// src/hooks/use-heimdall-user.ts

// Singleton cache - garante apenas 1 chamada HTTP
let cachedUser: HeimdallUser | null = null
let isLoading = false
let loadingPromise: Promise<HeimdallUser | null> | null = null
const subscribers = new Set<(user: HeimdallUser | null) => void>()

async function fetchHeimdallUser(): Promise<HeimdallUser | null> {
  // Se já tem cache, retorna imediatamente
  if (cachedUser !== null) return cachedUser

  // Se já está buscando, aguarda a mesma promise
  if (isLoading && loadingPromise) return loadingPromise

  // Faz a busca (apenas uma vez!)
  loadingPromise = fetch('/api/heimdall/user').then(...)

  // Notifica todos os subscribers
  notifySubscribers(data)

  return data
}
```

### 2. Context Provider

```typescript
// src/contexts/heimdall-user-context.tsx
export function HeimdallUserProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useHeimdallUserWithLoading() // Usa cache global

  const isAdmin = hasAdminPrivileges(user?.roles)
  const canEditGoRio = canEditGoRio(user?.roles)
  // Permissões de cursos (curadoria)
  const canApproveCourses = canApproveCourses(user?.roles)     // Casa Civil: aprovar/rejeitar
  const canPublishCourses = canPublishCourses(user?.roles)     // Casa Civil: publicar direto
  const canEditCourses = canEditCourses(user?.roles)           // Editor + Casa Civil: criar/editar
  const canManageEnrollments = canManageEnrollments(user?.roles) // Editor + Casa Civil: inscritos
  // ... outras permissões calculadas

  return (
    <HeimdallUserContext.Provider value={{ user, loading, isAdmin, canEditGoRio, canApproveCourses, ... }}>
      {children}
    </HeimdallUserContext.Provider>
  )
}
```

### 3. API Route Proxy

```typescript
// src/app/api/heimdall/user/route.ts
export async function GET() {
  const accessToken = cookies().get('access_token')

  // Chama API Heimdall
  const response = await getCurrentUserInfoApiV1UsersMeGet()

  return NextResponse.json({
    id: response.data.id,
    cpf: response.data.cpf,
    display_name: response.data.display_name,
    groups: response.data.groups,
    roles: response.data.roles, // ← Roles do Heimdall
  })
}
```

---

## 💻 Uso em Client Components

### Context Provider (Recomendado)

O modo mais eficiente de acessar roles em client components é através do context:

```typescript
'use client'
import { useHeimdallUserContext } from '@/contexts/heimdall-user-context'

export function MyComponent() {
  const {
    user,                  // Dados completos do usuário
    loading,               // Estado de carregamento
    isAdmin,               // É admin ou superadmin?
    canEditGoRio,          // Pode editar no GO Rio?
    canEditBuscaServices,  // Pode editar serviços?
    // Permissões de cursos (curadoria)
    hasCursosEditorAccess, // Acesso ao módulo de cursos (editor ou acima)
    canApproveCourses,     // Pode aprovar/rejeitar cursos (Casa Civil)
    canPublishCourses,     // Pode publicar cursos direto (Casa Civil)
    canEditCourses,        // Pode criar/editar/duplicar cursos
    canManageEnrollments,  // Pode gerenciar inscritos
  } = useHeimdallUserContext()

  if (loading) return <Skeleton />

  return (
    <div>
      {canEditCourses && <Button>Criar Curso</Button>}
      {canApproveCourses && <Button>Aprovar</Button>}
    </div>
  )
}
```

### Hooks Disponíveis (Alternativa)

Se não quiser usar o context, pode usar os hooks diretamente (mas eles também usam o cache global):

```typescript
import {
  useHeimdallUser,              // Retorna user completo
  useHeimdallUserWithLoading,   // Retorna user + loading state
  useHasRole,                   // Verifica roles específicas
  useIsAdmin,                   // Verifica se é admin/superadmin
  useHasGoRioAccess,            // Verifica acesso ao GO Rio (Capacitação + Emprego)
  useHasEmpregoTrabalhoAccess,  // Verifica acesso ao módulo Emprego e trabalho
  useCanEditGoRio,              // Verifica se pode editar GO Rio
  useHasBuscaServicesAccess,    // Verifica acesso a Serviços
  useCanEditBuscaServices,      // Verifica se pode editar serviços
  useIsBuscaServicesAdmin,      // Verifica se é admin de serviços
} from '@/hooks/use-heimdall-user'
```

### Exemplo: Mostrar/Ocultar Botão

```typescript
'use client'
import { useHeimdallUserContext } from '@/contexts/heimdall-user-context'

export function NewCourseButton() {
  const { canEditGoRio } = useHeimdallUserContext()

  if (!canEditGoRio) return null

  return <Button>Criar Novo Curso</Button>
}
```

### Exemplo: Diferentes UIs por Role

```typescript
'use client'
import { useHeimdallUserContext } from '@/contexts/heimdall-user-context'

export function Dashboard() {
  const { isAdmin, hasGoRioAccess, user } = useHeimdallUserContext()

  return (
    <div>
      <h1>Dashboard</h1>

      {isAdmin && <AdminPanel />}
      {hasGoRioAccess && <GoRioStats />}
      {user?.roles?.includes('busca:services:editor') && <ServicesDrafts />}
    </div>
  )
}
```

---

## 🖥️ Uso em Server Components

### Helpers Disponíveis

```typescript
import {
  getUserRolesServer,          // Retorna roles do usuário
  requireRoles,                // Exige roles específicas (redireciona se não tiver)
  requireGoRioAccess,          // Exige acesso GO Rio
  requireAdminAccess,          // Exige admin/superadmin
  requireBuscaServicesAccess,  // Exige acesso a serviços
  requireEmpregoTrabalhoAccess, // Exige acesso a Emprego e trabalho
} from '@/lib/server-auth'
```

### Exemplo: Proteger Página Inteira

```typescript
// src/app/(private)/(app)/admin-only/page.tsx
import { requireAdminAccess } from '@/lib/server-auth'

export default async function AdminPage() {
  // Se não for admin/superadmin, redireciona para /unauthorized
  await requireAdminAccess()

  return (
    <div>
      <h1>Painel Administrativo</h1>
    </div>
  )
}
```

### Exemplo: Renderização Condicional

```typescript
import { getUserRolesServer } from '@/lib/server-auth'
import { hasAdminPrivileges } from '@/types/heimdall-roles'

export default async function Dashboard() {
  const roles = await getUserRolesServer()
  const isAdmin = hasAdminPrivileges(roles)

  return (
    <div>
      <h1>Dashboard</h1>
      {isAdmin && <AdminStats />}
      {roles?.includes('go:admin') && <GoRioStats />}
    </div>
  )
}
```

---

## 🔒 Proteção de Rotas

### Método 1: Context Provider no Layout (Recomendado)

```typescript
// src/app/(private)/(app)/layout.tsx
import { HeimdallUserProvider } from '@/contexts/heimdall-user-context'

export default async function Layout({ children }) {
  return (
    <HeimdallUserProvider>
      {children}
    </HeimdallUserProvider>
  )
}
```

### Método 2: Server-Side Protection

```typescript
// src/app/(private)/(app)/gorio/page.tsx
import { requireGoRioAccess } from '@/lib/server-auth'

export default async function GorioPage() {
  await requireGoRioAccess() // Redireciona se não tiver acesso

  return <div>Conteúdo GO Rio</div>
}
```

### Método 3: Middleware Protection (Automático)

O middleware já protege automaticamente baseado em `route-permissions.ts`:

```typescript
// src/lib/route-permissions.ts
export const ROUTE_PERMISSIONS: Record<string, string[]> = {
  '/gorio/courses': [...COURSES_ROLES],        // admin, superadmin, go:admin, go:cursos:casa_civil, go:cursos:editor
  '/gorio/courses/new': [...COURSES_ROLES],
  '/gorio/courses/dashboard': [...COURSES_DASHBOARD_ROLES], // admin, superadmin, go:cursos:casa_civil (DEV-100)
  '/gorio/courses/course/*': [...COURSES_ROLES],
  '/gorio/oportunidades-mei': ['admin', 'superadmin', 'go:admin'],
  '/gorio/empregabilidade': [...EMPREGO_TRABALHO_ROLES],
  '/servicos-municipais/servicos': ['admin', 'superadmin', 'busca:services:admin', 'busca:services:editor'],
  '/cadmicro': [...CADMICRO_ROLES],   // admin, superadmin, cadmicro:admin, cadmicro:editor (+ flag FEATURE_CADMICRO)
  '/cadmicro/*': [...CADMICRO_ROLES], // a rota exata vem antes do curinga
}
```

> **Nota:** O layout `/gorio/layout.tsx` usa um `ProtectedRoute` com a união de `EMPREGO_TRABALHO_ROLES` + `COURSES_ROLES` (`GORIO_ROLES`), garantindo que tanto roles de cursos quanto de empregabilidade acessem suas respectivas sub-rotas dentro de `/gorio/*`.

---

## ➕ Adicionando Novos Módulos

### Passo 1: Definir Nova Role

```typescript
// src/types/heimdall-roles.ts
export type HeimdallRole =
  | 'admin'
  | 'superadmin'
  | 'go:admin'
  | 'busca:services:admin'
  | 'busca:services:editor'
  | 'analytics:viewer'  // ← Nova role

// Adicionar helper function
export function hasAnalyticsAccess(roles: string[] | undefined): boolean {
  if (!roles) return false
  return (
    hasAdminPrivileges(roles) ||
    roles.includes('analytics:viewer')
  )
}
```

### Passo 2: Adicionar no Context

```typescript
// src/contexts/heimdall-user-context.tsx
import { hasAnalyticsAccess } from '@/types/heimdall-roles'

interface HeimdallUserContextType {
  // ... existing properties
  hasAnalyticsAccess: boolean
}

export function HeimdallUserProvider({ children }) {
  const { user, loading } = useHeimdallUserWithLoading()
  const analyticsAccess = hasAnalyticsAccess(user?.roles)

  return (
    <HeimdallUserContext.Provider value={{ ..., hasAnalyticsAccess: analyticsAccess }}>
      {children}
    </HeimdallUserContext.Provider>
  )
}
```

### Passo 3: Configurar Permissões de Rota

```typescript
// src/lib/route-permissions.ts
export const ROUTE_PERMISSIONS: Record<string, string[]> = {
  '/analytics': ['admin', 'superadmin', 'analytics:viewer'],
  '/analytics/reports': ['admin', 'superadmin', 'analytics:viewer'],
}
```

### Passo 4: Adicionar no Menu

```typescript
// src/lib/menu-list.ts
{
  href: '/analytics',
  label: 'Analytics',
  icon: BarChart3,
  allowedRoles: ['admin', 'superadmin', 'analytics:viewer'],
}
```

---

## 📚 Exemplos Práticos

### Navegação sem Reload

```typescript
'use client'
import { useRouter } from 'next/navigation'

export function DataTable({ data }) {
  const router = useRouter()

  return (
    <DataTable
      data={data}
      onRowClick={(row) => {
        // ✅ Correto: Navegação client-side
        router.push(`/detail/${row.id}`)

        // ❌ Errado: Recarrega a página inteira
        // window.location.href = `/detail/${row.id}`
      }}
    />
  )
}
```

### Cache Global em Ação

```typescript
// Componente 1
function Header() {
  const { user } = useHeimdallUserContext() // Trigger: 1ª chamada HTTP
  return <div>{user?.display_name}</div>
}

// Componente 2 (montado ao mesmo tempo)
function Sidebar() {
  const { user } = useHeimdallUserContext() // Cache: Retorna instantaneamente
  return <div>{user?.roles?.length} roles</div>
}

// Componente 3 (montado depois)
function Dashboard() {
  const { user } = useHeimdallUserContext() // Cache: Retorna instantaneamente
  return <div>Welcome {user?.display_name}</div>
}

// Resultado: Apenas 1 chamada HTTP para os 3 componentes! 🎉
```

---

## 🔧 Troubleshooting

### Problema: Múltiplas chamadas à API Heimdall

**Causa**: Isso NÃO deveria mais acontecer com o cache global.

**Solução**:
1. Verifique se está usando `useHeimdallUserContext()` (context)
2. Certifique-se de que `HeimdallUserProvider` está no layout raiz
3. Verifique o Network tab - deve ter apenas 1 chamada

### Problema: Dados não atualizam após mudança de role

**Solução**: Limpe o cache manualmente:

```typescript
import { clearHeimdallUserCache } from '@/hooks/use-heimdall-user'

// Após logout ou mudança de permissões
clearHeimdallUserCache()
```

---

## ✅ Checklist para Novos Módulos

- [ ] Definir role(s) em `src/types/heimdall-roles.ts`
- [ ] Adicionar helpers de permissão (ex: `hasAnalyticsAccess()`)
- [ ] Adicionar propriedade no context (`src/contexts/heimdall-user-context.tsx`)
- [ ] Adicionar item no menu (`src/lib/menu-list.ts`)
- [ ] Configurar permissões de rota (`src/lib/route-permissions.ts`)
- [ ] Criar proteções server-side se necessário
- [ ] Testar cache global (deve ter apenas 1 chamada HTTP)

---

## 🚨 Regras de Ouro

1. **API Heimdall é a fonte única de verdade** - Nunca use roles do JWT
2. **Uma chamada HTTP apenas** - Cache global garante isso
3. **Use Context Provider** - `useHeimdallUserContext()` é o padrão
4. **Navegação client-side** - Use `router.push()`, nunca `window.location.href`
5. **Middleware valida primeiro** - Servidor sempre verifica permissões
6. **Context + Middleware** - Proteção dupla (UX + Segurança)

---

**Última atualização:** 2026-12-17 (CadMicro: sem Dashboard no menu)
**Sistema:** Heimdall RBAC com Cache Global
