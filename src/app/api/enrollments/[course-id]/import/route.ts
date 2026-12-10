import { postApiV1CoursesCourseIdEnrollmentsImport } from '@/http-gorio/inscricoes/inscricoes'
import { extractCourseApiErrorMessage } from '@/lib/course-api-error-message'
import { type NextRequest, NextResponse } from 'next/server'

/**
 * Mensagem que o toast mostra quando a Go API recusa a importação: o `error`
 * (ou `message`) do JSON, o texto puro do gateway ou o texto da página HTML do
 * Heimdall/Envoy (DEV-1105). Sem motivo no corpo, o texto genérico com o status.
 */
function importErrorMessage(raw: unknown, status: number): string {
  const fallback = `Erro ${status} ao importar inscrições`

  if (typeof raw === 'string' && raw.trimStart().startsWith('<')) {
    // Heimdall/Envoy returns an HTML error page — extract only the meaningful text
    // e.g. "denied by ext_authz: JWT validation failed: ..."
    const bodyText = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? raw
    const stripped = bodyText
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    // If stripped is just "403 Forbidden" or similar, use a friendly message instead
    if (/^\d{3}\s/.test(stripped)) {
      return `Sem permissão para importar inscrições (${status})`
    }
    return extractCourseApiErrorMessage(stripped) ?? fallback
  }

  return extractCourseApiErrorMessage(raw) ?? fallback
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ 'course-id': string }> }
) {
  try {
    const { 'course-id': courseId } = await params

    if (!courseId) {
      return NextResponse.json(
        { error: 'Course ID is required' },
        { status: 400 }
      )
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'File is required' }, { status: 400 })
    }

    // Validate file type
    const validTypes = [
      'text/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ]

    if (!validTypes.includes(file.type)) {
      return NextResponse.json(
        { error: 'Invalid file type. Only CSV and XLSX files are accepted.' },
        { status: 400 }
      )
    }

    // Validate file size (max 10MB)
    const maxSize = 10 * 1024 * 1024
    if (file.size > maxSize) {
      return NextResponse.json(
        { error: 'File too large. Maximum size is 10MB.' },
        { status: 400 }
      )
    }

    // Call the API to import enrollments
    const response = await postApiV1CoursesCourseIdEnrollmentsImport(
      Number.parseInt(courseId, 10),
      { file }
    )

    if (response.status === 202) {
      return NextResponse.json(response.data, { status: 202 })
    }

    // customFetchGoRio parses the body by content-type:
    // - JSON → object (Go API error shape: { error } — the generated
    //   ModelsErrorResponse says { message, code }, but the API does not use it
    //   on this route)
    // - HTML/plain → string (Heimdall/Envoy error page or gateway text)
    const raw: unknown = response.data
    const errorMessage = importErrorMessage(raw, response.status)

    console.error(
      `[enrollments/import] Backend returned ${response.status}. Raw body:`,
      raw
    )

    return NextResponse.json(
      { error: errorMessage },
      { status: response.status }
    )
  } catch (error) {
    console.error('[enrollments/import] Unexpected error:', error)
    return NextResponse.json(
      { error: 'Erro interno ao importar inscrições' },
      { status: 500 }
    )
  }
}
