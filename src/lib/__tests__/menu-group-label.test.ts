import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, test } from 'node:test'

// DEV-71: no menu lateral, o título do grupo logo acima de "Capacitação" passou
// de "GO Rio" para "Oportunidades Cariocas". Só o rótulo muda: os itens, as
// rotas e os papéis do grupo continuam os mesmos.

const SRC_ROOT = new URL('../../', import.meta.url)

// Ícones do Lucide viram componentes vazios: o teste só olha a estrutura do menu
const LUCIDE_STUB = `data:text/javascript,${encodeURIComponent(
  [
    'Bike',
    'Briefcase',
    'FileUser',
    'FolderKanban',
    'GraduationCap',
    'KeyRound',
    'LayoutGrid',
    'Settings',
    'Shield',
    'Signpost',
  ]
    .map(name => `export const ${name} = () => null;`)
    .join('\n')
)}`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'lucide-react') {
      return { url: LUCIDE_STUB, shortCircuit: true }
    }
    if (specifier.startsWith('@/')) {
      const target = new URL(`${specifier.slice(2)}.ts`, SRC_ROOT)
      return nextResolve(target.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { getMenuList, getFilteredMenuList } = await import('../menu-list.ts')
const { hasDashboardInMenu, getCadmicroHomeRedirect } = await import(
  '../dashboard-visibility.ts'
)

// DEV-644: o menu recebe as flags de runtime do servidor. Os testes de antes da
// flag descrevem o menu com a Dashboard de Capacitações ligada.
const FLAGS_ON = { coursesDashboard: true, cadmicro: false }
const FLAGS_OFF = { coursesDashboard: false, cadmicro: false }
// CadMicro: a flag liga a seção própria "CadMicro" (abaixo de Serviços municipais)
const FLAGS_CADMICRO_ON = { coursesDashboard: true, cadmicro: true }

// Todo item do menu que leva a uma página, em qualquer nível de submenu
function itemsWithHref(menu: ReturnType<typeof getMenuList>) {
  const found: { href: string; label: string; allowedRoles?: string[] }[] = []
  const visit = (item: {
    href?: string
    label: string
    allowedRoles?: string[]
    submenus?: unknown[]
  }) => {
    if (item.href) {
      found.push({
        href: item.href,
        label: item.label,
        allowedRoles: item.allowedRoles,
      })
    }
    for (const child of (item.submenus ?? []) as (typeof item)[]) {
      visit(child)
    }
  }
  for (const group of menu) {
    for (const item of group.menus) {
      visit(item)
    }
  }
  return found
}

// O Dashboard é a única exceção à regra "o item do menu tem os papéis da rota":
// a rota `/` segue aberta a `cadmicro:*` (o login sempre termina nela), mas o
// menu não mostra o item a quem só tem esses papéis. Ver `menu-list.ts`.
const CADMICRO_ONLY_ROLES = ['cadmicro:admin', 'cadmicro:editor']

// Papéis que o menu deve dar a um item com página: os da regra da rota, menos
// `cadmicro:*` no Dashboard
function menuRolesForRoute(href: string, routeRoles: readonly string[] | null) {
  const roles = routeRoles ?? []
  return href === '/'
    ? roles.filter(role => !CADMICRO_ONLY_ROLES.includes(role))
    : [...roles]
}

function groupOf(menu: ReturnType<typeof getMenuList>, label: string) {
  return menu.find(group => group.menus.some(item => item.label === label))
}

describe('menu lateral: grupo de Capacitação (DEV-71)', () => {
  test('o título do grupo acima de "Capacitação" é "Oportunidades Cariocas"', () => {
    const group = groupOf(getMenuList('/', FLAGS_ON), 'Capacitação')
    assert.ok(group, 'grupo com o item Capacitação não encontrado')
    assert.equal(group.groupLabel, 'Oportunidades Cariocas')
  })

  test('nenhum grupo do menu se chama mais "GO Rio"', () => {
    const labels = getMenuList('/', FLAGS_ON).map(group => group.groupLabel)
    assert.ok(!labels.includes('GO Rio'))
  })

  test('os itens e as rotas do grupo continuam os mesmos', () => {
    const group = groupOf(getMenuList('/', FLAGS_ON), 'Capacitação')
    assert.ok(group)
    assert.deepEqual(
      group.menus.map(item => item.label),
      ['Capacitação', 'Emprego e trabalho', 'Banco de currículos']
    )
    const capacitacao = group.menus.find(item => item.label === 'Capacitação')
    // DEV-100 acrescentou o Dashboard de Capacitações no topo do submenu
    assert.deepEqual(
      capacitacao?.submenus?.map(item => ('href' in item ? item.href : null)),
      ['/gorio/courses/dashboard', '/gorio/courses', '/gorio/courses/new']
    )
  })

  test('os demais grupos mantêm os títulos', () => {
    const labels = getMenuList('/', FLAGS_ON).map(group => group.groupLabel)
    assert.deepEqual(labels, [
      '',
      'Oportunidades Cariocas',
      'Serviços municipais',
      'Acesso restrito',
      'Configurações',
    ])
  })

  test('o menu filtrado por papel mostra o rótulo novo a quem tem o módulo', () => {
    const filtered = getFilteredMenuList('/', ['go:admin'], FLAGS_ON)
    const group = groupOf(filtered, 'Capacitação')
    assert.equal(group?.groupLabel, 'Oportunidades Cariocas')
  })
})

describe('menu lateral: Dashboard de Capacitações (DEV-100)', () => {
  function capacitacaoSubmenus(roles: string[]) {
    const group = groupOf(
      getFilteredMenuList('/', roles, FLAGS_ON),
      'Capacitação'
    )
    const capacitacao = group?.menus.find(item => item.label === 'Capacitação')
    return (
      capacitacao?.submenus?.map(item => ('href' in item ? item.href : null)) ??
      []
    )
  }

  test('Casa Civil, admin e superadmin veem o Dashboard em Capacitação', () => {
    for (const role of ['go:cursos:casa_civil', 'admin', 'superadmin']) {
      assert.deepEqual(
        capacitacaoSubmenus([role]),
        ['/gorio/courses/dashboard', '/gorio/courses', '/gorio/courses/new'],
        role
      )
    }
  })

  test('go:admin e o editor de cursos não veem o Dashboard', () => {
    for (const role of ['go:admin', 'go:cursos:editor']) {
      assert.deepEqual(
        capacitacaoSubmenus([role]),
        ['/gorio/courses', '/gorio/courses/new'],
        role
      )
    }
  })

  test('o item do menu usa os mesmos papéis da rota', async () => {
    const { ROUTE_PERMISSIONS } = await import('../route-permissions.ts')
    const group = groupOf(getMenuList('/', FLAGS_ON), 'Capacitação')
    const capacitacao = group?.menus.find(item => item.label === 'Capacitação')
    const dashboard = capacitacao?.submenus?.find(
      item => 'href' in item && item.href === '/gorio/courses/dashboard'
    )
    assert.ok(dashboard && 'href' in dashboard)
    assert.equal(dashboard.label, 'Dashboard')
    assert.deepEqual(
      dashboard.allowedRoles,
      ROUTE_PERMISSIONS['/gorio/courses/dashboard']
    )
  })
})

describe('menu lateral: flag de runtime da Dashboard de Capacitações (DEV-644)', () => {
  function capacitacaoHrefs(
    roles: string[],
    flags: { coursesDashboard: boolean }
  ) {
    const group = groupOf(getFilteredMenuList('/', roles, flags), 'Capacitação')
    const capacitacao = group?.menus.find(item => item.label === 'Capacitação')
    return (
      capacitacao?.submenus?.map(item => ('href' in item ? item.href : null)) ??
      []
    )
  }

  test('flag desligada: nenhum papel vê o Dashboard, nem os admins', () => {
    for (const role of [
      'go:cursos:casa_civil',
      'admin',
      'superadmin',
      'go:admin',
      'go:cursos:editor',
    ]) {
      assert.deepEqual(
        capacitacaoHrefs([role], FLAGS_OFF),
        ['/gorio/courses', '/gorio/courses/new'],
        role
      )
    }
  })

  test('flag desligada: o menu completo não tem o item da Dashboard', () => {
    const group = groupOf(getMenuList('/', FLAGS_OFF), 'Capacitação')
    const capacitacao = group?.menus.find(item => item.label === 'Capacitação')
    assert.deepEqual(
      capacitacao?.submenus?.map(item => ('href' in item ? item.href : null)),
      ['/gorio/courses', '/gorio/courses/new']
    )
  })

  test('flag desligada: o resto do menu fica igual ao da flag ligada', () => {
    const withoutDashboard = (flags: typeof FLAGS_ON) =>
      JSON.stringify(
        getFilteredMenuList('/', ['admin'], flags).map(group => ({
          ...group,
          menus: group.menus.map(menu => ({
            ...menu,
            icon: null,
            submenus: menu.submenus?.filter(
              item =>
                !('href' in item) || item.href !== '/gorio/courses/dashboard'
            ),
          })),
        }))
      )
    assert.equal(withoutDashboard(FLAGS_OFF), withoutDashboard(FLAGS_ON))
  })

  test('flag ligada: o Dashboard volta só para os papéis da rota', () => {
    assert.deepEqual(capacitacaoHrefs(['go:cursos:casa_civil'], FLAGS_ON), [
      '/gorio/courses/dashboard',
      '/gorio/courses',
      '/gorio/courses/new',
    ])
    assert.deepEqual(capacitacaoHrefs(['go:cursos:editor'], FLAGS_ON), [
      '/gorio/courses',
      '/gorio/courses/new',
    ])
  })
})

// DEV-1074: o item "Minha conta" não aparecia para `go:curriculos:admin` e
// `go:curriculos:editor`, embora a rota `/account` e o HEIMDALL_RBAC.md os
// aceitem: o item tinha uma lista de papéis própria, que ficou para trás quando
// o Banco de currículos entrou na regra da rota. Agora o item usa a regra.
describe('menu lateral: Minha conta (DEV-1074)', () => {
  type MenuList = ReturnType<typeof getMenuList>

  function labelsOf(menu: MenuList, groupLabel: string) {
    return (
      menu
        .find(group => group.groupLabel === groupLabel)
        ?.menus.map(item => item.label) ?? []
    )
  }

  test('os papéis do Banco de currículos veem "Minha conta" no grupo Configurações', () => {
    for (const role of ['go:curriculos:admin', 'go:curriculos:editor']) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_ON)
      assert.deepEqual(
        labelsOf(filtered, 'Configurações'),
        ['Minha conta'],
        role
      )
      const minhaConta = filtered
        .flatMap(group => group.menus)
        .find(item => item.label === 'Minha conta')
      assert.equal(minhaConta?.href, '/account', role)
    }
  })

  test('todo papel que a rota /account aceita vê o item "Minha conta"', async () => {
    const { ROUTE_PERMISSIONS } = await import('../route-permissions.ts')
    const roles = ROUTE_PERMISSIONS['/account']
    assert.ok(roles.length > 0)
    for (const role of roles) {
      const hrefs = itemsWithHref(getFilteredMenuList('/', [role], FLAGS_ON))
      assert.ok(
        hrefs.some(item => item.href === '/account'),
        `${role} não vê "Minha conta"`
      )
    }
  })

  test('o item usa os mesmos papéis da rota /account', async () => {
    const { ROUTE_PERMISSIONS } = await import('../route-permissions.ts')
    const item = itemsWithHref(getMenuList('/', FLAGS_ON)).find(
      entry => entry.href === '/account'
    )
    assert.ok(item)
    assert.equal(item.label, 'Minha conta')
    assert.deepEqual(item.allowedRoles, ROUTE_PERMISSIONS['/account'])
  })

  test('todo item do menu com página tem os papéis da regra da rota', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    const sorted = (roles?: readonly string[]) => [...(roles ?? [])].sort()
    for (const item of itemsWithHref(getMenuList('/', FLAGS_ON))) {
      assert.deepEqual(
        sorted(item.allowedRoles),
        sorted(menuRolesForRoute(item.href, getAllowedRoles(item.href))),
        `${item.label} (${item.href})`
      )
    }
  })

  test('papel que a rota /account não aceita não vê "Minha conta"', () => {
    for (const roles of [['go:papel:inexistente'], ['viewer'], ['']]) {
      const filtered = getFilteredMenuList('/', roles, FLAGS_ON)
      assert.deepEqual(filtered, [], roles.join())
    }
    assert.deepEqual(getFilteredMenuList('/', [], FLAGS_ON), [])
    assert.deepEqual(getFilteredMenuList('/', null, FLAGS_ON), [])
    assert.deepEqual(getFilteredMenuList('/', undefined, FLAGS_ON), [])
  })

  test('o Banco de currículos não ganha outros itens: só Dashboard, o módulo e Minha conta', () => {
    for (const role of ['go:curriculos:admin', 'go:curriculos:editor']) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_ON)
      assert.deepEqual(
        filtered.map(group => ({
          group: group.groupLabel,
          items: group.menus.map(item => item.label),
        })),
        [
          { group: '', items: ['Dashboard'] },
          { group: 'Oportunidades Cariocas', items: ['Banco de currículos'] },
          { group: 'Configurações', items: ['Minha conta'] },
        ],
        role
      )
    }
  })

  test('Redirecionamentos continua só para admin e superadmin', () => {
    for (const role of ['admin', 'superadmin']) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_ON)
      assert.deepEqual(
        labelsOf(filtered, 'Configurações'),
        ['Redirecionamentos', 'Minha conta'],
        role
      )
    }
    for (const role of [
      'go:admin',
      'go:empregabilidade:editor_com_curadoria',
      'busca:services:editor',
    ]) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_ON)
      assert.deepEqual(
        labelsOf(filtered, 'Configurações'),
        ['Minha conta'],
        role
      )
    }
  })
})

describe('menu lateral: CadMicro (flag FEATURE_CADMICRO)', () => {
  const CADMICRO_HREF = '/cadmicro'

  test('flag desligada: o item CadMicro não existe, para nenhum papel', () => {
    assert.equal(
      itemsWithHref(getMenuList('/', FLAGS_ON)).some(
        item => item.href === CADMICRO_HREF
      ),
      false
    )
    for (const role of ['admin', 'superadmin', 'cadmicro:editor']) {
      const hrefs = itemsWithHref(getFilteredMenuList('/', [role], FLAGS_ON))
      assert.equal(
        hrefs.some(item => item.href === CADMICRO_HREF),
        false,
        role
      )
    }
  })

  test('flag ligada: CadMicro é seção própria, abaixo de Serviços municipais', () => {
    const labels = getMenuList('/', FLAGS_CADMICRO_ON).map(
      group => group.groupLabel
    )
    assert.deepEqual(labels, [
      '',
      'Oportunidades Cariocas',
      'Serviços municipais',
      'CadMicro',
      'Acesso restrito',
      'Configurações',
    ])
    const topGroup = getMenuList('/', FLAGS_CADMICRO_ON).find(
      group => group.groupLabel === ''
    )
    assert.deepEqual(
      topGroup?.menus.map(item => item.label),
      ['Dashboard']
    )
    const cadmicroGroup = getMenuList('/', FLAGS_CADMICRO_ON).find(
      group => group.groupLabel === 'CadMicro'
    )
    assert.deepEqual(
      cadmicroGroup?.menus.map(item => item.label),
      ['Consulta de cadastro']
    )
  })

  test('flag ligada: o item "Consulta de cadastro" aponta para /cadmicro', () => {
    const item = itemsWithHref(getMenuList('/', FLAGS_CADMICRO_ON)).find(
      entry => entry.href === CADMICRO_HREF
    )
    assert.ok(item)
    assert.equal(item.label, 'Consulta de cadastro')
  })

  test('flag ligada: os papéis cadmicro:* veem só o módulo e Minha conta, sem Dashboard', () => {
    for (const role of ['cadmicro:admin', 'cadmicro:editor']) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_CADMICRO_ON)
      assert.deepEqual(
        filtered.map(group => ({
          group: group.groupLabel,
          items: group.menus.map(item => item.label),
        })),
        [
          { group: 'CadMicro', items: ['Consulta de cadastro'] },
          { group: 'Configurações', items: ['Minha conta'] },
        ],
        role
      )
    }
  })

  test('flag ligada: admin e superadmin veem o item; papéis de outros módulos não', () => {
    for (const role of ['admin', 'superadmin']) {
      const hrefs = itemsWithHref(
        getFilteredMenuList('/', [role], FLAGS_CADMICRO_ON)
      )
      assert.ok(
        hrefs.some(item => item.href === CADMICRO_HREF),
        role
      )
    }
    for (const role of [
      'go:admin',
      'go:curriculos:admin',
      'busca:services:editor',
      'go:empregabilidade:admin',
    ]) {
      const hrefs = itemsWithHref(
        getFilteredMenuList('/', [role], FLAGS_CADMICRO_ON)
      )
      assert.equal(
        hrefs.some(item => item.href === CADMICRO_HREF),
        false,
        role
      )
    }
  })

  test('com a flag ligada, todo item com página ainda tem os papéis da regra da rota', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    const sorted = (roles?: readonly string[]) => [...(roles ?? [])].sort()
    for (const item of itemsWithHref(getMenuList('/', FLAGS_CADMICRO_ON))) {
      assert.deepEqual(
        sorted(item.allowedRoles),
        sorted(menuRolesForRoute(item.href, getAllowedRoles(item.href))),
        `${item.label} (${item.href})`
      )
    }
  })
})

// Quem só tem `cadmicro:*` usa a consulta e a Minha conta: o Dashboard não
// aparece no menu dele (sidebar e menu do avatar). A rota `/` segue aberta a
// esses papéis, porque o login sempre termina em `/`: só o menu e a home mudam.
describe('menu lateral: sem Dashboard para quem só tem CadMicro', () => {
  function hasDashboardItem(roles: string[], flags: typeof FLAGS_ON) {
    return itemsWithHref(getFilteredMenuList('/', roles, flags)).some(
      item => item.href === '/'
    )
  }

  test('a rota / continua aberta a cadmicro:*: o login termina nela', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    for (const role of CADMICRO_ONLY_ROLES) {
      assert.ok(getAllowedRoles('/')?.includes(role), role)
    }
  })

  test('cadmicro:* sozinho não vê o Dashboard, com a flag do CadMicro ligada ou não', () => {
    for (const role of CADMICRO_ONLY_ROLES) {
      for (const flags of [FLAGS_ON, FLAGS_OFF, FLAGS_CADMICRO_ON]) {
        assert.equal(hasDashboardItem([role], flags), false, role)
      }
    }
  })

  test('flag do CadMicro desligada: cadmicro:* fica só com Minha conta', () => {
    for (const role of CADMICRO_ONLY_ROLES) {
      const filtered = getFilteredMenuList('/', [role], FLAGS_ON)
      assert.deepEqual(
        filtered.map(group => ({
          group: group.groupLabel,
          items: group.menus.map(item => item.label),
        })),
        [{ group: 'Configurações', items: ['Minha conta'] }],
        role
      )
    }
  })

  test('todo outro papel que a rota / aceita continua vendo o Dashboard', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    const others = (getAllowedRoles('/') ?? []).filter(
      role => !CADMICRO_ONLY_ROLES.includes(role)
    )
    assert.ok(others.includes('admin') && others.includes('superadmin'))
    for (const role of others) {
      assert.equal(hasDashboardItem([role], FLAGS_CADMICRO_ON), true, role)
    }
  })

  test('cadmicro:* somado a papel de outro módulo continua vendo o Dashboard', () => {
    for (const cadmicro of CADMICRO_ONLY_ROLES) {
      for (const other of [
        'go:admin',
        'go:cursos:editor',
        'go:curriculos:admin',
        'busca:services:editor',
      ]) {
        assert.equal(
          hasDashboardItem([cadmicro, other], FLAGS_CADMICRO_ON),
          true,
          `${cadmicro} + ${other}`
        )
      }
    }
  })
})

describe('menu do avatar: hasDashboardInMenu segue a regra da sidebar', () => {
  test('concorda com o item Dashboard da sidebar para qualquer combinação de papéis', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    const combos: string[][] = [
      [],
      [''],
      ['viewer'],
      ['go:papel:inexistente'],
      ['cadmicro:admin'],
      ['cadmicro:editor'],
      ['cadmicro:admin', 'cadmicro:editor'],
      ['cadmicro:editor', 'viewer'],
      ['cadmicro:editor', 'go:cursos:editor'],
      ['cadmicro:admin', 'busca:services:admin'],
      ...(getAllowedRoles('/') ?? []).map(role => [role]),
    ]
    for (const roles of combos) {
      const inSidebar = itemsWithHref(
        getFilteredMenuList('/', roles, FLAGS_CADMICRO_ON)
      ).some(item => item.href === '/')
      assert.equal(
        hasDashboardInMenu(roles),
        inSidebar,
        roles.join() || '(sem papéis)'
      )
    }
  })

  test('sem papéis, o Dashboard não aparece', () => {
    assert.equal(hasDashboardInMenu([]), false)
    assert.equal(hasDashboardInMenu(null), false)
    assert.equal(hasDashboardInMenu(undefined), false)
  })
})

// A regra pura do redirecionamento da home. Quem a aplica é o middleware (307):
// os testes dele estão em `cadmicro-flag-middleware.test.ts`.
describe('home (/): quem só tem CadMicro vai direto para a consulta', () => {
  test('cadmicro:* sozinho, com a flag ligada, vai para /cadmicro', () => {
    for (const roles of [
      ['cadmicro:admin'],
      ['cadmicro:editor'],
      ['cadmicro:admin', 'cadmicro:editor'],
    ]) {
      assert.equal(
        getCadmicroHomeRedirect(roles, FLAGS_CADMICRO_ON),
        '/cadmicro',
        roles.join()
      )
    }
  })

  test('flag do CadMicro desligada: a home abre normal (o módulo daria 404)', () => {
    for (const role of CADMICRO_ONLY_ROLES) {
      assert.equal(getCadmicroHomeRedirect([role], FLAGS_ON), null, role)
      assert.equal(getCadmicroHomeRedirect([role], FLAGS_OFF), null, role)
    }
  })

  test('quem vê o Dashboard não é redirecionado, nem com cadmicro:* somado', () => {
    for (const roles of [
      ['admin'],
      ['superadmin'],
      ['go:admin'],
      ['busca:services:editor'],
      ['cadmicro:editor', 'go:cursos:editor'],
      ['cadmicro:admin', 'admin'],
    ]) {
      assert.equal(
        getCadmicroHomeRedirect(roles, FLAGS_CADMICRO_ON),
        null,
        roles.join()
      )
    }
  })

  test('sem papéis, ou só com papéis que o CadMicro não aceita: a home abre normal', () => {
    for (const roles of [[], [''], ['viewer'], null, undefined]) {
      assert.equal(
        getCadmicroHomeRedirect(roles, FLAGS_CADMICRO_ON),
        null,
        String(roles)
      )
    }
  })

  test('o destino aceita esses papéis e está no menu deles: sem laço nem beco sem saída', async () => {
    const { getAllowedRoles } = await import('../route-permissions.ts')
    for (const role of CADMICRO_ONLY_ROLES) {
      const destination = getCadmicroHomeRedirect([role], FLAGS_CADMICRO_ON)
      assert.ok(destination, role)
      assert.notEqual(destination, '/', role)
      assert.ok(getAllowedRoles(destination)?.includes(role), role)
      const hrefs = itemsWithHref(
        getFilteredMenuList('/', [role], FLAGS_CADMICRO_ON)
      ).map(item => item.href)
      assert.ok(hrefs.includes(destination), role)
    }
  })
})
