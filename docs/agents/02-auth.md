# 02 — Autenticação e RBAC (Keycloak + Heimdall)

## Modelo

1. OAuth2/OIDC Identidade Carioca (Keycloak) → cookies httpOnly `access_token` / `refresh_token`.
2. Middleware valida JWT (expiry + refresh).
3. Middleware consulta Heimdall `GET /users/me` (cache só na memória do servidor, chaveado pelo `access_token`: `src/lib/heimdall-user-cache.ts`). O cookie legado `heimdall_user` vinha do cliente e **nunca** decide papéis nem CPF; não reintroduza cache de autorização em cookie sem assinatura.
4. `hasRouteAccess(path, roles)` via `ROUTE_PERMISSIONS` (páginas).
5. Rotas de API (`/api/*`): `hasApiRouteAccess` via `API_ROUTE_PERMISSIONS`, no mesmo middleware; responde `401`/`403` em JSON e nega rota sem regra.
6. Páginas: o middleware também aplica a `Content-Security-Policy` com nonce por requisição (seção [CSP](#csp-content-security-policy)).

**Não use next-auth.** Auth é cookies Keycloak + Heimdall; não há camada Auth.js.

Refresh da sessão: [`docs/TOKEN_REFRESH_STRATEGY.md`](../TOKEN_REFRESH_STRATEGY.md). O `maxAge` de `access_token`, `refresh_token` e `id_token` é o maior `exp` restante entre o access e o refresh (v1: o access de ~6 h; v2: o refresh de ~1 dia). Renovação de página bem-sucedida é um 307 para a mesma URL. Rede e 5xx não fazem logout SSO.

Diferente do [superapp](https://github.com/prefeitura-rio/superapp): aqui **Heimdall é obrigatório**.

## Arquivos âncora

| Concern | Path |
|---------|------|
| Middleware (auth, RBAC, CSP, flag MEI) | `src/middleware.ts` |
| CSP (nonce e política) | `src/lib/csp.ts`, `src/app/layout.tsx` |
| Mapa rota → papéis | `src/lib/route-permissions.ts` |
| Constantes de papéis | `src/types/heimdall-roles.ts` |
| Helpers middleware / Heimdall fetch | `src/lib/middleware-helpers.ts` |
| Cache server `/me` | `src/lib/heimdall-user-cache.ts`, `src/lib/heimdall-user.ts` |
| Cookies | `src/lib/auth-cookie-config.ts` |
| Refresh | `src/lib/token-refresh.ts`, `docs/TOKEN_REFRESH_STRATEGY.md` |
| Auth API | `src/app/api/auth/{callback/keycloak,refresh,logout,token-status}` |
| Context/hooks client | `src/contexts/heimdall-user-context.tsx`, `src/hooks/use-heimdall-user.ts` |

## CSP (Content-Security-Policy)

Toda resposta de **página** (HTML) sai com `Content-Security-Policy` (OWASP ASVS V14.4.3); as de API (`/api/*`, JSON) ficam sem. Está **em vigor**, não em `Report-Only`.

- `src/middleware.ts` gera um nonce por requisição (`generateNonce`), monta a política (`buildContentSecurityPolicy`) e a grava na **requisição** (`x-nonce` e `Content-Security-Policy`, de onde o Next tira o nonce e o carimba em todos os scripts dele) e na **resposta** (o que o navegador aplica). Toda resposta de página que segue para a renderização repassa os cabeçalhos da requisição (`NextResponse.next({ request: { headers } })`); se criar outra, passe os mesmos `requestHeaders`. Renovação de sessão bem-sucedida é um `307` para a mesma URL (os cookies novos vão no redirect; o nonce novo sai na request seguinte). A CSP continua no redirect, aplicada pelo middleware externo.
- `src/app/layout.tsx` é `force-dynamic` (página estática não recebe nonce: o Next só o aplica numa página renderizada na requisição) e passa o nonce ao `ThemeProvider` (o script inline do tema). Script inline novo precisa do nonce: `(await headers()).get(CSP_NONCE_HEADER)`.
- `script-src 'self' 'nonce-…' 'strict-dynamic'`: markup injetado (`<script>` inline, `onerror=`, `javascript:`) e `<script src>` sem o nonce não rodam, que é o que fecha o XSS comum; com `strict-dynamic`, script criado por um script com nonce herda a confiança (os chunks do Next), então a CSP não substitui sanitizar o que entra no DOM. `style-src` mantém `'unsafe-inline'` (Radix, sonner, TipTap usam `style` inline). `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`. Sem `unsafe-eval` em produção.
- Origens liberadas, e só elas: GCS (`https://storage.googleapis.com`) em `img-src` e `connect-src` (as imagens e o `PUT` do upload por URL assinada); em `frame-src`, `*.acesso.gov.br` (o iframe oculto do "Sair" no Chrome: `sso.*/logout` responde 302 para `servicos.*`, e o `frame-src` vale para cada redirecionamento) e o Keycloak da Identidade Carioca (o `post_logout_redirect_uri`), este lido de `NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL` (e o Gov.br de `NEXT_PUBLIC_GOVBR_BASE_URL`, se fora de `acesso.gov.br`). O login e o logout são navegações de topo (a CSP não as restringe) e o BFF é a própria origem.
- Tela nova que carrega imagem de outro host, ou o navegador que chama outra origem, **precisa** do host em `src/lib/csp.ts` (e em `src/lib/__tests__/csp.test.ts`); senão o navegador bloqueia e a violação aparece no console. Não use `'unsafe-inline'`/`'unsafe-eval'` em `script-src` nem `https:` aberto para contornar.
- `src/instrumentation-client.ts` liga o `jitless` do Zod no navegador: o Zod 4 sonda `new Function` para compilar schemas, e sem `unsafe-eval` essa sonda vira uma violação no console. Biblioteca nova que use `eval`/`new Function` no navegador tem o mesmo efeito: confira o console de uma tela que a use.
- Em `next dev` entram `'unsafe-eval'` (o React remonta erros do servidor com `eval`) e `ws:`/`wss:` (HMR).

## Papéis (exemplos)

- Globais: `admin`, `superadmin`
- Cursos: `go:admin`, `go:cursos:*` (ver `COURSES_ROLES`)
- Empregabilidade: `go:empregabilidade:*` (ver `EMPREGO_TRABALHO_ROLES`)
- Serviços: `busca:services:admin`, `busca:services:editor`
- CadMicro: `cadmicro:admin`, `cadmicro:editor` (ver `CADMICRO_ROLES`; mais `admin` e `superadmin`; `go:admin` não entra). Somam-se à flag `FEATURE_CADMICRO`

Matriz completa: [`HEIMDALL_RBAC.md`](../../HEIMDALL_RBAC.md).

## Ao criar rota nova

> Quem só tem `cadmicro:*` precisa estar também em `'/'`, `'/account'` e `BACKOFFICE_ROLES` de `route-permissions.ts`; sem isso cai em `/unauthorized`. Os dois papéis passam, por isso, a ler os catálogos compartilhados (`/api/departments` etc.).
>
> O Dashboard é a exceção entre menu e rota: `'/'` segue aceitando `cadmicro:*` (o login sempre termina nela; sem isso cai em `/unauthorized`), mas o menu não o mostra a quem só tem esses papéis. `src/lib/dashboard-visibility.ts` deriva os papéis do item da regra de `'/'` menos `cadmicro:*`, e o `middleware.ts` redireciona a home desse perfil para `/cadmicro` com 307 (com `FEATURE_CADMICRO` ligada). Não tire `cadmicro:*` de `'/'` para "esconder" o Dashboard.

1. Adicionar path em `ROUTE_PERMISSIONS` com os papéis corretos (rota de API nova: em `API_ROUTE_PERMISSIONS`, com o caminho da pasta em `src/app/api`).
2. Se a rota aparece no sidebar, atualizar `src/lib/menu-list.ts`.
3. Sem papel adequado → `/unauthorized`. Logs do middleware nunca levam o CPF: use o identificador opaco de `src/lib/log-user-ref.ts`.

## O que fazer / não fazer

**Fazer**

- Reusar helpers de auth/Heimdall existentes.
- Tratar falha Heimdall / sem papel de forma explícita (não “liberar” por omissão).

**Não fazer**

- Introduzir next-auth / Auth.js.
- Proteger rotas **só** no client (sidebar hide ≠ segurança).
- Hardcodar bypass de RBAC em produção.

## Docs detalhadas

- [`HEIMDALL_RBAC.md`](../../HEIMDALL_RBAC.md)
- [`docs/TOKEN_REFRESH_STRATEGY.md`](../TOKEN_REFRESH_STRATEGY.md)
