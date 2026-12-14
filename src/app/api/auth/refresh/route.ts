import { getSessionCookieConfig } from '@/lib/auth-cookie-config'
import {
  accessNeedsRefresh,
  refreshAccessToken,
  refreshStillValid,
} from '@/lib/token-refresh'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
} as const

export async function POST() {
  try {
    const cookieStore = await cookies()
    const refreshToken = cookieStore.get('refresh_token')?.value
    const accessToken = cookieStore.get('access_token')?.value
    const existingIdToken = cookieStore.get('id_token')?.value

    // Access ainda fora da folga: não olha o refresh. Na v1 ele vence em 30
    // min e o access segue por horas; um 401 aqui faria o timer deslogar.
    if (accessToken && !accessNeedsRefresh(accessToken)) {
      return NextResponse.json(
        { success: true, refreshed: false },
        { headers: NO_STORE }
      )
    }

    if (!refreshToken || !refreshStillValid(refreshToken)) {
      return NextResponse.json(
        { success: false, error: 'No refresh token available' },
        { status: 401, headers: NO_STORE }
      )
    }

    const refreshResult = await refreshAccessToken(refreshToken)

    if (!refreshResult.success || !refreshResult.accessToken) {
      const status = refreshResult.failureKind === 'invalid' ? 401 : 503
      return NextResponse.json(
        {
          success: false,
          error: refreshResult.error || 'Failed to refresh token',
        },
        { status, headers: NO_STORE }
      )
    }

    const refreshToStore = refreshResult.newRefreshToken ?? refreshToken
    const config = getSessionCookieConfig(
      refreshResult.accessToken,
      refreshToStore
    )
    const response = NextResponse.json(
      { success: true, refreshed: true },
      { headers: NO_STORE }
    )

    response.cookies.set('access_token', refreshResult.accessToken, config)
    response.cookies.set('refresh_token', refreshToStore, config)

    const idToken = refreshResult.newIdToken ?? existingIdToken
    if (idToken) {
      response.cookies.set('id_token', idToken, config)
    }

    return response
  } catch (error) {
    console.error('Error during token refresh:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error during token refresh' },
      { status: 500, headers: NO_STORE }
    )
  }
}
