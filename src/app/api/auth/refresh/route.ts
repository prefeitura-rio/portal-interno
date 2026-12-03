import {
  getAccessTokenCookieConfig,
  getIdTokenCookieConfig,
  getRefreshTokenCookieConfig,
} from '@/lib/auth-cookie-config'
import { refreshAccessToken } from '@/lib/token-refresh'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

// Desabilitar cache completamente nesta rota
export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function POST() {
  try {
    const cookieStore = await cookies()
    const refreshToken = cookieStore.get('refresh_token')
    const existingIdToken = cookieStore.get('id_token')?.value

    if (!refreshToken) {
      console.log('❌ No refresh token found')
      return NextResponse.json(
        {
          success: false,
          error: 'No refresh token available',
        },
        { status: 401 }
      )
    }

    console.log('🔄 Refreshing access token...')

    const refreshResult = await refreshAccessToken(refreshToken.value)

    if (refreshResult.success && refreshResult.accessToken) {
      console.log('✅ Token refresh successful')

      const response = NextResponse.json({
        success: true,
        message: 'Token refreshed successfully',
      })

      // Set new access token
      response.cookies.set(
        'access_token',
        refreshResult.accessToken,
        getAccessTokenCookieConfig(refreshResult.accessToken)
      )

      // Set new refresh token if provided
      if (refreshResult.newRefreshToken) {
        response.cookies.set(
          'refresh_token',
          refreshResult.newRefreshToken,
          getRefreshTokenCookieConfig(refreshResult.newRefreshToken)
        )
      }

      // Renova o hint do logout. Sem id_token novo, o cookie antigo segue com
      // a vida do refresh token atual, para não sumir no meio da sessão.
      const idToken = refreshResult.newIdToken ?? existingIdToken
      if (idToken) {
        response.cookies.set(
          'id_token',
          idToken,
          getIdTokenCookieConfig(
            refreshResult.newRefreshToken ?? refreshToken.value
          )
        )
      }

      // Headers anti-cache
      response.headers.set(
        'Cache-Control',
        'no-store, no-cache, must-revalidate, proxy-revalidate'
      )
      response.headers.set('Pragma', 'no-cache')
      response.headers.set('Expires', '0')

      return response
    }

    console.log('❌ Token refresh failed:', refreshResult.error)
    return NextResponse.json(
      {
        success: false,
        error: refreshResult.error || 'Failed to refresh token',
      },
      { status: 401 }
    )
  } catch (error) {
    console.error('❌ Error during token refresh:', error)
    return NextResponse.json(
      {
        success: false,
        error: 'Internal server error during token refresh',
      },
      { status: 500 }
    )
  }
}
