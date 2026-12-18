import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { registerSrcLoader } from './support/register-src-loader.ts'

// DEV-644: a Dashboard de Capacitações fica atrás da flag de runtime
// FEATURE_COURSES_DASHBOARD, lida só no servidor e segura por padrão (só o
// valor exato 'true' liga). Desligada, o menu esconde o item e a página e o
// BFF respondem 404 para todos os papéis.

registerSrcLoader()
const {
  isCoursesDashboardEnabled,
  isCadmicroEnabled,
  isCadmicroMockEnabled,
  getRuntimeFeatureFlags,
} = await import('../feature-flags.ts')
const dashboardLayoutSource = readFileSync(
  new URL(
    '../../app/(private)/(app)/gorio/courses/dashboard/layout.tsx',
    import.meta.url
  ),
  'utf8'
)
const dashboardRoute = readFileSync(
  new URL('../../app/api/courses/dashboard/route.ts', import.meta.url),
  'utf8'
)
const { createElement } = await import('react')
const { renderToStaticMarkup } = await import('react-dom/server')
const { FeatureFlagsProvider, useFeatureFlags } = await import(
  '../../contexts/feature-flags-context.tsx'
)

const ORIGINAL_FLAG = process.env.FEATURE_COURSES_DASHBOARD
const ORIGINAL_CADMICRO_FLAG = process.env.FEATURE_CADMICRO
const ORIGINAL_CADMICRO_MOCK = process.env.CADMICRO_MOCK_DATA

function setFlag(value: string | undefined): void {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, 'FEATURE_COURSES_DASHBOARD')
  } else {
    process.env.FEATURE_COURSES_DASHBOARD = value
  }
}

function setCadmicroFlag(value: string | undefined): void {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, 'FEATURE_CADMICRO')
  } else {
    process.env.FEATURE_CADMICRO = value
  }
}

function setCadmicroMockFlag(value: string | undefined): void {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, 'CADMICRO_MOCK_DATA')
  } else {
    process.env.CADMICRO_MOCK_DATA = value
  }
}

// Cada flag começa desligada: um teste não depende do ambiente de quem o roda
beforeEach(() => {
  setCadmicroFlag(undefined)
  setCadmicroMockFlag(undefined)
})

afterEach(() => {
  setFlag(ORIGINAL_FLAG)
  setCadmicroFlag(ORIGINAL_CADMICRO_FLAG)
  setCadmicroMockFlag(ORIGINAL_CADMICRO_MOCK)
})

const OFF_VALUES = [
  undefined,
  '',
  'false',
  'FALSE',
  'TRUE',
  'True',
  '1',
  'yes',
  ' true',
  'true ',
]

describe('isCoursesDashboardEnabled (DEV-644)', () => {
  test('só o valor exato "true" liga', () => {
    setFlag('true')
    assert.equal(isCoursesDashboardEnabled(), true)
    assert.deepEqual(getRuntimeFeatureFlags(), {
      coursesDashboard: true,
      cadmicro: false,
    })
  })

  test('ausente ou qualquer outro valor deixa desligado', () => {
    for (const value of OFF_VALUES) {
      setFlag(value)
      assert.equal(isCoursesDashboardEnabled(), false, JSON.stringify(value))
      assert.deepEqual(getRuntimeFeatureFlags(), {
        coursesDashboard: false,
        cadmicro: false,
      })
    }
  })

  test('lê process.env a cada chamada (troca sem novo build)', () => {
    setFlag('true')
    assert.equal(isCoursesDashboardEnabled(), true)
    setFlag('false')
    assert.equal(isCoursesDashboardEnabled(), false)
  })
})

describe('isCadmicroEnabled (FEATURE_CADMICRO)', () => {
  test('só o valor exato "true" liga', () => {
    setCadmicroFlag('true')
    assert.equal(isCadmicroEnabled(), true)
    assert.deepEqual(getRuntimeFeatureFlags(), {
      coursesDashboard: false,
      cadmicro: true,
    })
  })

  test('ausente ou qualquer outro valor deixa desligado', () => {
    for (const value of OFF_VALUES) {
      setCadmicroFlag(value)
      assert.equal(isCadmicroEnabled(), false, JSON.stringify(value))
      assert.equal(getRuntimeFeatureFlags().cadmicro, false)
    }
  })

  test('é independente da flag da Dashboard de Capacitações', () => {
    setFlag('true')
    assert.equal(isCadmicroEnabled(), false)
    setFlag(undefined)
    setCadmicroFlag('true')
    assert.equal(isCoursesDashboardEnabled(), false)
  })

  test('lê process.env a cada chamada (troca sem novo build)', () => {
    setCadmicroFlag('true')
    assert.equal(isCadmicroEnabled(), true)
    setCadmicroFlag('false')
    assert.equal(isCadmicroEnabled(), false)
  })
})

describe('isCadmicroMockEnabled (CADMICRO_MOCK_DATA)', () => {
  test('só o valor exato "true" liga', () => {
    setCadmicroMockFlag('true')
    assert.equal(isCadmicroMockEnabled(), true)
  })

  test('ausente ou qualquer outro valor deixa desligado', () => {
    for (const value of OFF_VALUES) {
      setCadmicroMockFlag(value)
      assert.equal(isCadmicroMockEnabled(), false, JSON.stringify(value))
    }
  })

  test('é independente de FEATURE_CADMICRO', () => {
    setCadmicroMockFlag('true')
    setCadmicroFlag(undefined)
    assert.equal(isCadmicroMockEnabled(), true)
    assert.equal(isCadmicroEnabled(), false)
  })

  test('não entra em getRuntimeFeatureFlags (só servidor / BFF)', () => {
    setCadmicroMockFlag('true')
    setCadmicroFlag('true')
    assert.deepEqual(getRuntimeFeatureFlags(), {
      coursesDashboard: false,
      cadmicro: true,
    })
  })
})

describe('página /gorio/courses/dashboard atrás da flag (DEV-644)', () => {
  // Fonte em vez de importar o layout: `next/navigation` quebra no Node puro.
  test('layout chama notFound quando a flag está desligada', () => {
    assert.match(dashboardLayoutSource, /isCoursesDashboardEnabled\(\)/)
    assert.match(dashboardLayoutSource, /notFound\(\)/)
    assert.match(
      dashboardLayoutSource,
      /export const dynamic = 'force-dynamic'/
    )
  })

  test('página e BFF são dinâmicos: a flag nunca é congelada no build', () => {
    assert.match(dashboardRoute, /export const dynamic = 'force-dynamic'/)
    assert.match(dashboardRoute, /isCoursesDashboardEnabled\(\)/)
  })
})

describe('CadMicro atrás da flag: layout da tela', () => {
  // Não importa o layout em runtime: ProtectedRoute puxa next/navigation e
  // quebra no Node puro. A cobertura comportamental fica no middleware; aqui
  // conferimos o fio (flag, papéis, mock banner) no fonte.
  const layoutSource = readFileSync(
    new URL('../../app/(private)/(app)/cadmicro/layout.tsx', import.meta.url),
    'utf8'
  )

  test('é dinâmico e respeita FEATURE_CADMICRO + papéis', () => {
    assert.match(layoutSource, /export const dynamic = 'force-dynamic'/)
    assert.match(layoutSource, /isCadmicroEnabled\(\)/)
    assert.match(layoutSource, /notFound\(\)/)
    assert.match(layoutSource, /requiredRoles=\{\[\.\.\.CADMICRO_ROLES\]\}/)
  })
})

describe('CadMicro atrás da flag: rotas dinâmicas', () => {
  test('o BFF lê a flag a cada requisição (nunca congelada no build)', () => {
    for (const path of [
      '../../app/api/cadmicro/pessoas/[cpf]/route.ts',
      '../../app/api/cadmicro/equipamentos/route.ts',
    ]) {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8')
      assert.match(source, /export const dynamic = 'force-dynamic'/, path)
      assert.match(source, /isCadmicroEnabled\(\)/, path)
      assert.match(source, /shouldServeCadmicroMock\(\)/, path)
    }
  })
})

describe('flags no client (DEV-644)', () => {
  function Consumer() {
    const flags = useFeatureFlags()
    return `coursesDashboard=${flags.coursesDashboard};cadmicro=${flags.cadmicro}`
  }

  test('fora do provider, tudo desligado', () => {
    assert.equal(
      renderToStaticMarkup(createElement(Consumer)),
      'coursesDashboard=false;cadmicro=false'
    )
  })

  test('o provider repassa o valor vindo do servidor', () => {
    assert.equal(
      renderToStaticMarkup(
        createElement(
          FeatureFlagsProvider,
          { flags: { coursesDashboard: true, cadmicro: true } },
          createElement(Consumer)
        )
      ),
      'coursesDashboard=true;cadmicro=true'
    )
  })

  test('nenhum componente client lê FEATURE_* nem importa o módulo das flags', () => {
    const srcDir = fileURLToPath(new URL('../../', import.meta.url))
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry)
        if (statSync(path).isDirectory()) {
          if (entry !== '__tests__') walk(path)
          continue
        }
        if (!/\.tsx?$/.test(entry)) continue
        const source = readFileSync(path, 'utf8')
        if (!/^\s*['"]use client['"]/.test(source)) continue
        if (
          /process\.env\.FEATURE_/.test(source) ||
          /import\s+\{[^}]*\}\s+from\s+['"]@\/lib\/feature-flags['"]/.test(
            source
          )
        ) {
          offenders.push(path.slice(srcDir.length))
        }
      }
    }
    walk(srcDir)
    assert.deepEqual(offenders, [])
  })
})
