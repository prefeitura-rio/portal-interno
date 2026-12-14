# Estratégia de refresh da sessão

O portal-interno renova o access token da Identidade Carioca (Keycloak) enquanto o refresh ainda é um JWT com `exp` no futuro. A sessão fica nos cookies httpOnly `access_token`, `refresh_token` e `id_token`. Não há next-auth.

O documento descreve o comportamento que o código precisa manter. A implementação está em `src/lib/token-refresh.ts`, `src/lib/auth-cookie-config.ts`, `src/lib/middleware-helpers.ts` (`evaluateSessionRenewal`) e `src/middleware.ts`.

## Por que a vida do cookie é o maior `exp`

Produção ainda está na Identidade Carioca v1. Staging já está na v2. Os dois emitem access e refresh como JWT, com durações invertidas:

| | Access (`typ=Bearer`) | Refresh (`typ=Refresh`) |
|---|---|---|
| v1 (produção) | cerca de 6 horas | cerca de 30 minutos |
| v2 (staging) | 5 minutos | cerca de 1 dia |

Os três cookies compartilham o mesmo `maxAge`: o maior tempo que ainda resta entre o access e o refresh que acabamos de gravar (`max(exp - now)`, só dos `exp` legíveis). Sem `exp` legível nos dois, o cookie vive 1 dia (`SESSION_COOKIE_MAX_AGE_FALLBACK`).

Na v2 o refresh é o maior. O access vencido continua no jar, e o middleware distingue uma sessão para renovar de uma visita anônima. Na v1 o access é o maior. A sessão dura cerca de 6 horas. O refresh de 30 minutos não apaga os cookies no meio desse intervalo.

O login (`GET /api/auth/callback/keycloak`) grava os três cookies com essa mesma conta, via `getSessionCookieConfig(access, refresh)`.

Flags, em todo ponto que grava sessão (callback, refresh, middleware): `httpOnly`, `secure: true` (sempre, inclusive fora de `NODE_ENV=production`), `sameSite: 'lax'`, `path: '/'`. O `id_token` só serve de `id_token_hint` no logout. A v2 só o devolve quando o login pediu `scope=openid`. Quando a renovação não traz um id token novo, o cookie anterior é regravado com a vida nova da sessão.

## Quando o access precisa de renovação

`accessNeedsRefresh` é verdadeiro quando o access está ausente, ilegível, vencido, ou a **60 segundos** ou menos do `exp` (`ACCESS_REFRESH_LEEWAY_SECONDS`). 60 segundos cobrem o relógio e a request que ainda vai usar o token. Na v1 o access dura horas, então a folga não antecipa a renovação.

Enquanto o access está fora dessa folga, a validade do refresh não entra na decisão. Um refresh opaco ou já vencido mantém a sessão se o access ainda vale. Isso importa na v1: depois de 30 minutos o refresh vence e o access segue por horas. Consultar o refresh nesse intervalo derrubaria a sessão.

`refreshStillValid` exige um JWT com `exp` estritamente no futuro. Os dois realms emitem refresh JWT. Sem `exp` no futuro não há o que renovar.

`accessStillUsable` é mais frouxo que a folga: o `exp` ainda está no futuro, mesmo dentro dos 60 segundos. Serve só para a falha transitória abaixo. Um access ilegível não é utilizável.

## Decisão

`evaluateSessionRenewal` roda em toda página, antes do RBAC. `/unauthorized` e `/login-error` são puladas, para um redirect de erro não renovar e voltar a redirecionar.

| Access | Refresh | Página | API autenticada | `POST /api/auth/refresh` |
|---|---|---|---|---|
| Fora da folga (mais de 60 s) | qualquer um | segue, sem chamar o Keycloak | segue, sem chamar o Keycloak | `200 { success: true, refreshed: false }`, sem chamar o Keycloak |
| Precisa renovar | JWT com `exp` no futuro, Keycloak ok | **307** para a mesma URL, cookies novos | `next()` com `Set-Cookie` e o header `Cookie` reescrito | `200 { success: true, refreshed: true }` e `Set-Cookie` |
| Ausente | JWT com `exp` no futuro, Keycloak ok | **307** para a mesma URL. Página protegida não vai ao login | igual à linha de cima | igual à linha de cima |
| Precisa renovar, e o access ainda está dentro do `exp` | Keycloak em rede, timeout ou 5xx | segue com o access antigo | segue com o access antigo | `503`, cookies intactos |
| Ausente ou já vencido | Keycloak em rede, timeout ou 5xx | **503** sem corpo, cookies intactos | **503** JSON, cookies intactos | `503`, cookies intactos |
| Precisa renovar | ausente, opaco, vencido, ou Keycloak 400/401 | logout SSO | `401` JSON, cookies intactos. A próxima navegação de página faz o logout SSO | `401`. O timer navega ao logout SSO |
| Nenhum dos dois | — | anônimo: página pública segue, protegida vai ao login | `401` | `401` |

Rotas de API públicas (`/api/auth/refresh`, `/api/auth/token-status`, callback, login, logout, `/api/health`) não passam por essa decisão. O refresh público é o próprio `POST`.

## Página: 307, não `next()`

Renovação bem-sucedida responde `307` para a mesma URL (`request.nextUrl.clone()`), com `Cache-Control: private, no-store` e os três cookies. A request seguinte renderiza e chama o Heimdall com o access novo.

`NextResponse.next()` deixaria o Server Component e o `GET /users/me` no JWT velho: o `Set-Cookie` só vale para o browser, e `cookies()` na mesma request ainda lê o header que chegou.

O middleware externo grava a CSP no 307. O nonce novo sai na request seguinte, porque o 307 não segue para a renderização.

Se o access que o Keycloak devolveu ainda cai na folga de 60 segundos, o 307 renovaria de novo para sempre. Nesse caso a sessão é encerrada (logout SSO). Com o broker de logout desligado, o refresh recém-emitido é revogado antes, para não deixar uma sessão órfã no Keycloak. Com `NEXT_PUBLIC_IDENTIDADE_CARIOCA_BROKER_LOGOUT=true`, essa revogação no servidor não acontece: a sessão do Keycloak precisa chegar viva ao logout no navegador, que passa pelo Gov.br.

## API: o handler precisa ver o access novo

`cookies()` na route lê o header `Cookie` da request, não o `Set-Cookie` da resposta. Depois de renovar, o middleware copia todos os headers originais, troca access, refresh e id token nesse `Cookie` (os outros cookies, como o `state` do OAuth, ficam) e segue com `NextResponse.next({ request: { headers } })`. O browser recebe o `Set-Cookie` na mesma resposta.

O RBAC dessa request usa a string do access novo, não o cookie velho. O cache do Heimdall é chaveado por esse access.

Se a renovação rotacionou o refresh e o RBAC responde 403, o 403 ainda leva os cookies novos. Sem isso o browser ficaria com o refresh que o Keycloak já invalidou, e a navegação seguinte cairia no logout SSO.

Falha transitória com access já vencido: `503` e `{ "error": "Token refresh unavailable" }`, `Cache-Control: private, no-store`, sem `Set-Cookie`. A próxima chamada tenta de novo.

## Timer de quem fica na tela

`TokenRefreshProvider` envolve o layout privado (`src/app/(private)/layout.tsx`). O hook `useTokenRefresh` faz `POST /api/auth/refresh` a cada 60 segundos e quando a aba volta a `visible`. Não dispara no mount: a navegação que abriu a página já passou pelo middleware.

O POST é quem decide. Com access fora da folga ele responde `refreshed: false` e não rotaciona o refresh. 401 (refresh morto e access já na folga ou ausente) faz `window.location.assign('/api/auth/sso-logout')` e para o timer. 503 e falha de rede não deslogam; a verificação seguinte tenta de novo. Há um guard para não empilhar dois POSTs.

`GET /api/auth/token-status` continua público e devolve só metadados (`expiresAt`, `isExpired`, `hasRefreshToken`). Os JWTs não saem no JSON. `decideTokenRefreshAction` espelha a mesma folga de 60 segundos para quem ler esses metadados. O timer não depende dele.

## Chamada ao Keycloak

```
POST ${NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL}/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
refresh_token=${refresh guardado}
client_id=${NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID}
client_secret=${IDENTIDADE_CARIOCA_CLIENT_SECRET}
```

Timeout de 5 segundos (`AbortSignal.timeout`). `cache: 'no-store'`. O corpo passa por `readKeycloakTokenResponse`: HTML com status 200, JSON sem `access_token` ou corpo ilegível é falha transitória, com log `[TOKEN_REFRESH] Refresh failed:` (status, content-type, prévia mascarada). 400 e 401 são sessão inválida (`invalid_grant` e equivalentes). Outros status HTTP são transitórios.

Base URL, client id ou client secret ausentes também são falha transitória, sem `fetch` e sem logout. Ambiente mal configurado não apaga a sessão.

Uma renovação em voo por valor de refresh, neste processo. Página e API, ou o timer e uma navegação, com o mesmo refresh, compartilham a mesma chamada e não rotacionam o token duas vezes.

A v2 devolve um refresh novo a cada sucesso (rotação) e o `exp` dele anda para a frente. Gravamos esse refresh. Se a resposta não trouxer refresh, regravamos o que enviamos. O `id_token` novo substitui o cookie; se não vier, o anterior permanece.

## Logout quando a sessão morre

Sessão morta na página chama `handleSsoLogout(request, 'login')`: revoga o refresh no Keycloak (exceto no logout pelo broker), apaga os cookies e responde **303** para o logout do Keycloak, com `id_token_hint` quando o id token é do emissor configurado, e `post_logout_redirect_uri` no login do admin. O destino vem do ambiente. A query string da request é ignorada.

Prefetch e prerender recebem **503** sem `Set-Cookie`. Um 2xx seria cacheado pelo Chrome e a navegação real não passaria de novo pelo logout.

O timer, no 401, navega para `GET /api/auth/sso-logout`, que faz o mesmo logout. Não chama `GET /api/auth/logout` (esse só apaga a sessão local e responde 204).

## O que o código preserva

- O `maxAge` dos três cookies é o maior tempo restante entre o access e o refresh gravados agora.
- Com o access fora da folga de 60 segundos, a validade do refresh fica de fora da decisão. Vale para o middleware e para o `POST /api/auth/refresh`.
- Página renovada com sucesso responde 307 para a mesma URL. API renovada com sucesso reescreve o header `Cookie` encaminhado ao handler.
- Rede, timeout, 5xx e corpo ilegível mantêm os cookies. Access ainda dentro do `exp` segue na request. Access já vencido vira 503.
- 400 e 401 do Keycloak, ou refresh sem `exp` no futuro quando o access já precisa renovar, encerram a sessão pelo logout SSO na página.
- O timer não chama o Keycloak enquanto o access tem mais de 60 segundos, para não rotacionar o refresh à toa.

## Onde está no código

| Peça | Arquivo |
|---|---|
| Folga, validade, `maxAge`, single-flight, chamada ao Keycloak | `src/lib/token-refresh.ts` |
| Flags e `maxAge` compartilhado | `src/lib/auth-cookie-config.ts` |
| 307 da página, Cookie encaminhado, logout em sessão morta | `src/lib/middleware-helpers.ts` |
| Ordem: renovar, depois RBAC e CSP | `src/middleware.ts` |
| POST do timer | `src/app/api/auth/refresh/route.ts` |
| Timer (60 s e `visibilitychange`) | `src/hooks/use-token-refresh.ts`, `src/components/providers/token-refresh-provider.tsx` |
| Cookies no login | `src/app/api/auth/callback/keycloak/route.ts` |
| Logout SSO | `src/lib/sso-logout.ts` |
| Metadados públicos do token | `src/app/api/auth/token-status/route.ts`, `src/lib/token-status.ts` |

Testes que travam esse contrato: `src/lib/__tests__/session-refresh.test.ts` (v1 de 6 h contra refresh de 30 min, v2 de 1 dia contra access de 5 min, 307, 503, Cookie encaminhado, POST que não desloga com access ainda válido), `sso-logout.test.ts`, `csp-middleware.test.ts`, `token-status-no-tokens.test.ts`, `keycloak-token-callback.test.ts`.
