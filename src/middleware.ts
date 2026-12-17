import {
  type MiddlewareConfig,
  type NextRequest,
  NextResponse,
} from 'next/server'
import {
  CSP_HEADER,
  CSP_NONCE_HEADER,
  buildContentSecurityPolicy,
  generateNonce,
} from './lib/csp'
import { checkCsrfOrigin } from './lib/csrf-origin'
import { getCadmicroHomeRedirect } from './lib/dashboard-visibility'
import {
  isCadmicroEnabled,
  isPageDisabledByFeatureFlag,
} from './lib/feature-flags'
import { getLogUserRef, redactCpfForLog } from './lib/log-user-ref'
import {
  type SessionCookies,
  cookieHeaderWithSession,
  evaluateSessionRenewal,
  getUserFromHeimdallWithCache,
  handleUnauthorizedUser,
  writeSessionCookies,
} from './lib/middleware-helpers'
import { redirectToKeycloakLogin } from './lib/oauth-state'
import {
  describeRouteForLog,
  findApiRoutePermission,
  hasApiRouteAccess,
  hasRouteAccess,
} from './lib/route-permissions'
import {
  accessNeedsRefresh,
  accessStillUsable,
  refreshAccessToken,
  refreshStillValid,
} from './lib/token-refresh'

const publicRoutes = [
  { path: '/description', whenAuthenticated: 'next' },
  { path: '/authentication-required/wallet', whenAuthenticated: 'redirect' },
  { path: '/manifest.json', whenAuthenticated: 'next' },
  { path: '/unauthorized', whenAuthenticated: 'next' },
  { path: '/login-error', whenAuthenticated: 'next' },
] as const

function matchRoute(pathname: string, routePath: string): boolean {
  // Handle exact match
  if (routePath === pathname) {
    return true
  }

  // Handle wildcard match (ending with /*)
  if (routePath.endsWith('/*')) {
    const baseRoute = routePath.slice(0, -2) // Remove /*
    return pathname.startsWith(`${baseRoute}/`) || pathname === baseRoute
  }

  return false
}

function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/')
}

function apiErrorResponse(status: 401 | 403, error: string): NextResponse {
  return NextResponse.json({ error }, { status })
}

/** 403 depois de rotacionar o refresh ainda precisa gravar os cookies novos. */
function apiDenied(
  status: 401 | 403,
  error: string,
  session: SessionCookies | null
): NextResponse {
  const response = apiErrorResponse(status, error)
  if (session) writeSessionCookies(response, session)
  return response
}

/**
 * RBAC das rotas de API (BFF): confere sessão e papéis antes do handler, com
 * as regras de `API_ROUTE_PERMISSIONS`. Responde JSON (401/403) em vez de
 * redirecionar, e nega por padrão a rota sem regra. Os logs levam só o padrão
 * da rota (nunca o caminho com CPF) e a referência opaca do usuário.
 */
async function handleApiRequest(request: NextRequest): Promise<NextResponse> {
  const path = request.nextUrl.pathname
  const route = findApiRoutePermission(path)

  // CSRF: mutação vinda de outra origem é recusada antes de tudo, inclusive
  // nas rotas públicas (refresh), porque o navegador anexa os cookies
  // SameSite=Lax de sessão em requisições de sites irmãos (DEV-198). O logout
  // por GET também, porque encerra a sessão (DEV-980)
  const csrf = checkCsrfOrigin(request)
  if (!csrf.allowed) {
    console.warn(
      `[MIDDLEWARE] API ${request.method} ${route?.pattern ?? redactCpfForLog(path)} rejected: ${csrf.reason} request (CSRF)`
    )
    return apiErrorResponse(403, 'Forbidden')
  }

  if (route?.permission.kind === 'public') {
    return NextResponse.next()
  }

  const accessToken = request.cookies.get('access_token')?.value
  const refreshToken = request.cookies.get('refresh_token')?.value
  let authToken = accessToken
  let session: {
    accessToken: string
    refreshToken: string
    idToken?: string
  } | null = null

  if (!accessToken || accessNeedsRefresh(accessToken)) {
    if (!refreshToken || !refreshStillValid(refreshToken)) {
      return apiErrorResponse(
        401,
        accessToken ? 'Token expired' : 'Unauthorized'
      )
    }

    const refreshed = await refreshAccessToken(refreshToken)
    if (!refreshed.success || !refreshed.accessToken) {
      if (
        refreshed.failureKind === 'transient' &&
        accessStillUsable(accessToken)
      ) {
        authToken = accessToken
      } else if (refreshed.failureKind === 'transient') {
        return NextResponse.json(
          { error: 'Token refresh unavailable' },
          {
            status: 503,
            headers: { 'Cache-Control': 'private, no-store' },
          }
        )
      } else {
        return apiErrorResponse(401, 'Token expired')
      }
    } else if (accessNeedsRefresh(refreshed.accessToken)) {
      return apiErrorResponse(401, 'Token expired')
    } else {
      const refreshToStore = refreshed.newRefreshToken ?? refreshToken
      session = {
        accessToken: refreshed.accessToken,
        refreshToken: refreshToStore,
        idToken: refreshed.newIdToken ?? request.cookies.get('id_token')?.value,
      }
      authToken = refreshed.accessToken
    }
  }

  if (!authToken) {
    return apiErrorResponse(401, 'Unauthorized')
  }

  const requestHeaders = new Headers(request.headers)
  if (session) {
    requestHeaders.set(
      'cookie',
      cookieHeaderWithSession(request.headers.get('cookie'), session)
    )
  }
  const response = NextResponse.next(
    session ? { request: { headers: requestHeaders } } : undefined
  )
  if (session) writeSessionCookies(response, session)

  if (route?.permission.kind === 'authenticated') {
    return response
  }

  const userRef = await getLogUserRef(authToken)

  if (!route) {
    console.warn(
      `[${userRef}] [MIDDLEWARE] API access denied: no permission rule for ${request.method} ${redactCpfForLog(path)} (see API_ROUTE_PERMISSIONS)`
    )
    return apiDenied(403, 'Forbidden', session)
  }

  const user = await getUserFromHeimdallWithCache(request, response, authToken)

  if (!hasApiRouteAccess(route.permission, user?.roles)) {
    console.warn(
      `[${userRef}] [MIDDLEWARE] API access denied for ${request.method} ${route.pattern}: missing required role (see API_ROUTE_PERMISSIONS)`
    )
    return apiDenied(403, 'Forbidden', session)
  }

  return response
}

/**
 * 404 de página respondido pelo próprio middleware. Não dá para reescrever para
 * `/_not-found`: o middleware roda de novo no caminho reescrito e o RBAC nega
 * rota sem regra. E o `notFound()` no layout já chega com o corpo em streaming
 * (status 200), então o status 404 sai daqui.
 */
function pageNotFoundResponse(): NextResponse {
  return new NextResponse(
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Página não encontrada</title></head><body><h1>404</h1><p>Página não encontrada.</p><p><a href="/">Voltar ao início</a></p></body></html>',
    {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  )
}

/**
 * Páginas: RBAC por `ROUTE_PERMISSIONS`. `requestHeaders` leva o nonce e a CSP
 * da requisição; toda resposta que segue para a renderização (`next()`) a
 * repassa, e o Next carimba o nonce nos scripts que emite (DEV-1072).
 */
async function handlePageRequest(
  request: NextRequest,
  requestHeaders: Headers
): Promise<NextResponse> {
  const path = request.nextUrl.pathname

  const publicRoute = publicRoutes.find(route => matchRoute(path, route.path))
  const authToken = request.cookies.get('access_token')
  const response = NextResponse.next({ request: { headers: requestHeaders } })

  // TEMPORARY: Block access to "oportunidades-mei" routes when feature flag is enabled
  // TODO: Remove this block once MEI is ready for production
  if (
    path.includes('oportunidades-mei') &&
    process.env.NEXT_PUBLIC_FEATURE_FLAG === 'true'
  ) {
    return await handleUnauthorizedUser(request)
  }

  const renewal = await evaluateSessionRenewal(request)
  if (renewal.action === 'redirect' || renewal.action === 'dead') {
    return renewal.response
  }
  if (renewal.action === 'unavailable') {
    return new NextResponse(null, {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store' },
    })
  }

  if (!authToken && publicRoute) {
    return response
  }

  if (!authToken && !publicRoute) {
    // Login no Keycloak com o state do OAuth gravado em cookie (DEV-262)
    return redirectToKeycloakLogin(request)
  }

  if (authToken && !publicRoute) {
    // Role-based access control (RBAC) using the server-side Heimdall user cache
    // (keyed by access_token; the client-controlled heimdall_user cookie is ignored)
    // Fetch user once (with cache) and verify route access based on roles from /me
    const user = await getUserFromHeimdallWithCache(
      request,
      response,
      authToken.value
    )

    const userRoles = user?.roles ?? null

    // Opaque, non-reversible user reference: logs must never carry the CPF
    const userRef = await getLogUserRef(authToken.value)

    // Check if user has access to the requested route
    const hasAccess = hasRouteAccess(path, userRoles, userRef)

    if (!hasAccess) {
      // User doesn't have required roles for this route. O log leva o padrão
      // da rota, nunca o caminho: a ficha do Banco de Currículos tem o CPF do
      // candidato nele (/gorio/banco-curriculos/[cpf])
      console.warn(
        `[${userRef}] [MIDDLEWARE] Access denied for path: ${describeRouteForLog(path)} (see route-permissions.ts)`
      )
      return await handleUnauthorizedUser(request)
    }

    // Tela desligada por flag de runtime (DEV-644): 404 para todos os papéis,
    // depois do RBAC acima (a flag soma-se a ele, não o substitui)
    if (isPageDisabledByFeatureFlag(path)) {
      return pageNotFoundResponse()
    }

    // Quem só tem papéis do CadMicro não vê o Dashboard no menu: a home o leva
    // direto à consulta, com 307 antes de renderizar e sem outra ida ao
    // Heimdall (os papéis já vieram do /users/me acima). A rota `/` segue
    // aberta a esses papéis no RBAC, porque o login sempre termina nela. Com a
    // flag desligada a home abre normal. Redirect na página (`redirect()`)
    // sairia em streaming (200 + redirect no payload) e consultaria o Heimdall
    // de novo.
    if (path === '/') {
      const cadmicroHome = getCadmicroHomeRedirect(userRoles, {
        cadmicro: isCadmicroEnabled(),
      })
      if (cadmicroHome) {
        const redirectUrl = request.nextUrl.clone()
        redirectUrl.pathname = cadmicroHome
        redirectUrl.search = ''
        return NextResponse.redirect(redirectUrl)
      }
    }

    return response
  }

  // Handle case where user has auth token but is accessing a public route
  if (authToken && publicRoute) {
    return response
  }

  return response
}

export async function middleware(request: NextRequest) {
  if (isApiPath(request.nextUrl.pathname)) {
    return await handleApiRequest(request)
  }

  // CSP com nonce por requisição (DEV-1072, OWASP ASVS V14.4.3). O `x-nonce`
  // e a política vão na requisição, que é de onde o Next tira o nonce para os
  // scripts dele (a página precisa ser dinâmica: ver `app/layout.tsx`), e a
  // política vai também na resposta, que é a que o navegador aplica. Fica nas
  // respostas de página, inclusive o 404 e os redirecionamentos; as de API
  // (JSON) saem em `handleApiRequest`, sem CSP.
  const nonce = generateNonce()
  const policy = buildContentSecurityPolicy(nonce)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(CSP_NONCE_HEADER, nonce)
  requestHeaders.set(CSP_HEADER, policy)

  const response = await handlePageRequest(request, requestHeaders)
  response.headers.set(CSP_HEADER, policy)
  return response
}

export const config: MiddlewareConfig = {
  matcher: [
    /*
     * Match all page paths except for the ones starting with:
     * - api (API routes, matched by the entry below)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     * - pdf.worker.min.mjs (worker do pdf.js do CadMicro, de /public)
     */
    {
      source:
        '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|pdf\\.worker\\.min\\.mjs$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
    // API routes (BFF): RBAC by API_ROUTE_PERMISSIONS (see handleApiRequest)
    '/api/:path*',
  ],
}
