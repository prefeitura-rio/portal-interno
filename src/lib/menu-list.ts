import type { RuntimeFeatureFlags } from '@/lib/feature-flags'
import { getAllowedRoles } from '@/lib/route-permissions'
import {
  CADMICRO_ROLES,
  COURSES_DASHBOARD_ROLES,
  COURSES_ROLES,
  CURRICULOS_ROLES,
} from '@/types/heimdall-roles'
import {
  Bike,
  Briefcase,
  FileUser,
  FolderKanban,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  type LucideIcon,
  Settings,
  Shield,
  Signpost,
} from 'lucide-react'

export type Submenu = {
  href: string
  label: string
  active?: boolean
  allowedRoles?: string[]
}

export type SubmenuGroup = {
  label: string
  submenus: Submenu[]
  allowedRoles?: string[]
}

export type MenuItem = Submenu | SubmenuGroup

function isSubmenuGroup(item: MenuItem): item is SubmenuGroup {
  return 'submenus' in item && !('href' in item)
}

type Menu = {
  href: string
  label: string
  active?: boolean
  icon: LucideIcon
  submenus?: MenuItem[]
  allowedRoles?: string[]
}

type Group = {
  groupLabel: string
  menus: Menu[]
}

const COURSES_DASHBOARD_HREF = '/gorio/courses/dashboard'
const ACCOUNT_HREF = '/account'

/**
 * Menu completo. `featureFlags` vem do servidor (`getRuntimeFeatureFlags()`,
 * via `FeatureFlagsProvider`): com a Dashboard de Capacitações desligada
 * (DEV-644), o item some do submenu de Capacitação para todos os papéis.
 */
export function getMenuList(
  pathname: string,
  featureFlags: RuntimeFeatureFlags
): Group[] {
  return [
    {
      groupLabel: '',
      menus: [
        {
          href: '/',
          label: 'Dashboard',
          icon: LayoutGrid,
          submenus: [],
          allowedRoles: [
            'admin',
            'superadmin',
            'go:admin',
            'go:cursos:casa_civil',
            'go:cursos:editor',
            'busca:services:admin',
            'busca:services:editor',
            'go:empregabilidade:admin',
            'go:empregabilidade:editor_sem_curadoria',
            'go:empregabilidade:editor_com_curadoria',
            'go:curriculos:admin',
            'go:curriculos:editor',
            'cadmicro:admin',
            'cadmicro:editor',
          ],
        },
      ],
    },
    {
      groupLabel: 'Oportunidades Cariocas',
      menus: [
        {
          href: '',
          label: 'Capacitação',
          icon: GraduationCap,
          allowedRoles: [...COURSES_ROLES],
          submenus: [
            {
              href: COURSES_DASHBOARD_HREF,
              label: 'Dashboard',
              allowedRoles: [...COURSES_DASHBOARD_ROLES],
            },
            {
              href: '/gorio/courses',
              label: 'Cursos',
              allowedRoles: [...COURSES_ROLES],
            },
            {
              href: '/gorio/courses/new',
              label: 'Novo Curso',
              allowedRoles: [...COURSES_ROLES],
            },
          ].filter(
            item =>
              featureFlags.coursesDashboard ||
              item.href !== COURSES_DASHBOARD_HREF
          ),
        },
        {
          href: '',
          label: 'Emprego e trabalho',
          icon: Briefcase,
          allowedRoles: [
            'admin',
            'superadmin',
            'go:admin',
            'go:empregabilidade:admin',
            'go:empregabilidade:editor_sem_curadoria',
            'go:empregabilidade:editor_com_curadoria',
          ],
          submenus: [
            {
              label: 'MEI',
              allowedRoles: ['admin', 'superadmin', 'go:admin'],
              submenus: [
                {
                  href: '/gorio/oportunidades-mei',
                  label: 'Oportunidades MEI',
                  allowedRoles: ['admin', 'superadmin', 'go:admin'],
                },
                {
                  href: '/gorio/oportunidades-mei/new',
                  label: 'Nova oportunidade MEI',
                  allowedRoles: ['admin', 'superadmin', 'go:admin'],
                },
              ],
            },
            {
              label: 'Empregabilidade',
              allowedRoles: [
                'admin',
                'superadmin',
                'go:admin',
                'go:empregabilidade:admin',
                'go:empregabilidade:editor_sem_curadoria',
                'go:empregabilidade:editor_com_curadoria',
              ],
              submenus: [
                {
                  href: '/gorio/empregabilidade',
                  label: 'Vagas',
                  allowedRoles: [
                    'admin',
                    'superadmin',
                    'go:admin',
                    'go:empregabilidade:admin',
                    'go:empregabilidade:editor_sem_curadoria',
                    'go:empregabilidade:editor_com_curadoria',
                  ],
                },
                {
                  href: '/gorio/empregabilidade/new',
                  label: 'Nova vaga',
                  allowedRoles: [
                    'admin',
                    'superadmin',
                    'go:admin',
                    'go:empregabilidade:admin',
                    'go:empregabilidade:editor_sem_curadoria',
                    'go:empregabilidade:editor_com_curadoria',
                  ],
                },
              ],
            },
          ],
        },
        {
          href: '/gorio/banco-curriculos',
          label: 'Banco de currículos',
          icon: FileUser,
          submenus: [],
          allowedRoles: [...CURRICULOS_ROLES],
        },
      ]
        .map(menu => {
          // TEMPORARY: Hide MEI submenus when feature flag is enabled (Empregabilidade remains visible)
          // TODO: Remove this block once MEI is ready for production
          if (
            menu.label === 'Emprego e trabalho' &&
            process.env.NEXT_PUBLIC_FEATURE_FLAG === 'true'
          ) {
            return {
              ...menu,
              submenus: menu.submenus?.filter(item => {
                if (isSubmenuGroup(item)) {
                  return item.label !== 'MEI'
                }
                return true
              }),
            }
          }
          return menu
        })
        .filter(menu => {
          if (menu.label === 'Emprego e trabalho') {
            return !menu.submenus || menu.submenus.length > 0
          }
          return true
        }),
    },
    {
      groupLabel: 'Serviços municipais',
      menus: [
        {
          href: '',
          label: 'Serviços municipais',
          icon: FolderKanban,
          allowedRoles: [
            'admin',
            'superadmin',
            'busca:services:admin',
            'busca:services:editor',
          ],
          submenus: [
            {
              href: '/servicos-municipais/servicos',
              label: 'Serviços',
              allowedRoles: [
                'admin',
                'superadmin',
                'busca:services:admin',
                'busca:services:editor',
              ],
            },
            {
              href: '/servicos-municipais/servicos/new',
              label: 'Novo Serviço',
              allowedRoles: [
                'admin',
                'superadmin',
                'busca:services:admin',
                'busca:services:editor',
              ],
            },
          ],
        },
      ],
    },
    // CadMicro: o grupo nem existe com a flag desligada (FEATURE_CADMICRO)
    ...(featureFlags.cadmicro
      ? [
          {
            groupLabel: 'CadMicro',
            menus: [
              {
                href: '/cadmicro',
                label: 'Consulta de cadastro',
                icon: Bike,
                submenus: [],
                allowedRoles: [...CADMICRO_ROLES],
              },
            ],
          },
        ]
      : []),
    {
      groupLabel: 'Acesso restrito',
      menus: [
        {
          href: '',
          label: 'RBAC Secretaria',
          icon: Shield,
          allowedRoles: ['admin', 'superadmin'],
          submenus: [
            {
              href: '/superadmin/vinculos-secretaria/adicionar',
              label: 'Adicionar vínculo de secretaria',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/superadmin/vinculos-secretaria/consultar',
              label: 'Consultar vínculos de secretaria',
              allowedRoles: ['admin', 'superadmin'],
            },
          ],
        },
        {
          href: '/heimdall',
          label: 'Heimdall admin',
          icon: KeyRound,
          allowedRoles: ['admin', 'superadmin'],
          submenus: [
            {
              href: '/heimdall',
              label: 'Dashboard',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/usuarios',
              label: 'Usuários',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/grupos',
              label: 'Grupos',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/papeis',
              label: 'Papéis',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/acoes',
              label: 'Ações',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/mapeamentos',
              label: 'Mapeamentos',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/comparar',
              label: 'Comparar ambientes',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/health',
              label: 'Health',
              allowedRoles: ['admin', 'superadmin'],
            },
            {
              href: '/heimdall/documentacao',
              label: 'Documentação',
              allowedRoles: ['admin', 'superadmin'],
            },
          ],
        },
      ],
    },
    {
      groupLabel: 'Configurações',
      menus: [
        // {
        //   href: '/users',
        //   label: 'Users',
        //   icon: Users,
        // },
        {
          href: '/redirecionamentos',
          label: 'Redirecionamentos',
          icon: Signpost,
          submenus: [],
          allowedRoles: ['admin', 'superadmin'],
        },
        {
          href: ACCOUNT_HREF,
          label: 'Minha conta',
          icon: Settings,
          // Os mesmos papéis da regra da rota (DEV-1074): uma lista própria aqui
          // já deixou de fora o Banco de currículos. Sem regra, ninguém vê o item.
          allowedRoles: [...(getAllowedRoles(ACCOUNT_HREF) ?? [])],
        },
      ],
    },
  ]
}

/**
 * Filters menu items based on user roles from Heimdall
 * @param pathname - Current pathname
 * @param userRoles - Array of user's roles from Heimdall API
 * @param featureFlags - Runtime feature flags from the server (DEV-644)
 * @returns Filtered menu list based on user permissions
 */
export function getFilteredMenuList(
  pathname: string,
  userRoles: string[] | null | undefined,
  featureFlags: RuntimeFeatureFlags
): Group[] {
  if (!userRoles || userRoles.length === 0) return []

  const fullMenuList = getMenuList(pathname, featureFlags)

  return fullMenuList
    .map(group => ({
      ...group,
      menus: group.menus
        .filter(
          menu =>
            !menu.allowedRoles ||
            menu.allowedRoles.some(role => userRoles.includes(role))
        )
        .map(menu => ({
          ...menu,
          submenus:
            menu.submenus
              ?.map(item => {
                if (isSubmenuGroup(item)) {
                  // Filter submenus within the group
                  const filteredSubmenus = item.submenus.filter(
                    submenu =>
                      !submenu.allowedRoles ||
                      submenu.allowedRoles.some(role =>
                        userRoles.includes(role)
                      )
                  )
                  // Only include the group if it has submenus and user has permission
                  if (
                    filteredSubmenus.length > 0 &&
                    (!item.allowedRoles ||
                      item.allowedRoles.some(role => userRoles.includes(role)))
                  ) {
                    return { ...item, submenus: filteredSubmenus }
                  }
                  return null
                }
                // Regular submenu - filter by role
                if (
                  !item.allowedRoles ||
                  item.allowedRoles.some(role => userRoles.includes(role))
                ) {
                  return item
                }
                return null
              })
              .filter((item): item is MenuItem => item !== null) || [],
        }))
        .filter(
          menu =>
            menu.submenus === undefined ||
            menu.submenus.length > 0 ||
            menu.href !== ''
        ),
    }))
    .filter(group => group.menus.length > 0)
}
