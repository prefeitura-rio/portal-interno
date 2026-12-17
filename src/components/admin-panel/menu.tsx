'use client'

import { Ellipsis, LogOut } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { CollapseMenuButton } from '@/components/admin-panel/collapse-menu-button'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useFeatureFlags } from '@/contexts/feature-flags-context'
import { useHeimdallUserWithLoading } from '@/hooks/use-heimdall-user'
import { useLogout } from '@/hooks/use-logout'
import { getFilteredMenuList } from '@/lib/menu-list'
import { cn } from '@/lib/utils'

interface MenuProps {
  isOpen: boolean | undefined
  /** Sheet mobile já tem o header com logo; sem isso sobra mt-8 em cima. */
  compactTop?: boolean
}

export function Menu({ isOpen, compactTop = false }: MenuProps) {
  const pathname = usePathname()
  const { user, loading: roleLoading } = useHeimdallUserWithLoading()
  const featureFlags = useFeatureFlags()
  const menuList = getFilteredMenuList(pathname, user?.roles, featureFlags)
  const { isLoading: logoutLoading, handleLogout } = useLogout()
  const navClassName = cn(
    'h-full w-full',
    compactTop ? 'mt-2' : 'mt-8'
  )

  // Show loading state while fetching user role
  if (roleLoading) {
    return (
      <ScrollArea className="[&>div>div[style]]:!block">
        <nav className={navClassName}>
          <div className="flex items-center justify-center h-32">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
          </div>
        </nav>
      </ScrollArea>
    )
  }

  return (
    <ScrollArea className="[&>div>div[style]]:!block">
      <nav className={navClassName}>
        <ul className="flex flex-col min-h-[calc(100vh-48px-36px-16px-32px)] lg:min-h-[calc(100vh-32px-40px-32px)] items-start space-y-1 px-2">
          {menuList.map(({ groupLabel, menus }, index) => (
            // pt-5 só entre seções: no primeiro grupo (ex.: CadMicro sozinho,
            // sem Dashboard) o padding sobraria como espaço vazio no topo.
            <li
              className={cn('w-full', groupLabel && index > 0 ? 'pt-5' : '')}
              key={index}
            >
              {(isOpen && groupLabel) || isOpen === undefined ? (
                <p className="text-sm font-medium text-muted-foreground px-4 pb-2 max-w-[248px] truncate">
                  {groupLabel}
                </p>
              ) : !isOpen && isOpen !== undefined && groupLabel ? (
                <TooltipProvider>
                  <Tooltip delayDuration={100}>
                    <TooltipTrigger className="w-full">
                      <div className="w-full flex justify-center items-center">
                        <Ellipsis className="h-5 w-5" />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      <p>{groupLabel}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <p className="pb-2" />
              )}
              {menus.map(
                ({ href, label, icon: Icon, active, submenus }, index) =>
                  !submenus || submenus.length === 0 ? (
                    <div className="w-full" key={index}>
                      <TooltipProvider disableHoverableContent>
                        <Tooltip delayDuration={100}>
                          <TooltipTrigger asChild>
                            <Button
                              variant={
                                (active === undefined &&
                                  (href === '/'
                                    ? pathname === href
                                    : pathname.startsWith(href))) ||
                                active
                                  ? 'secondary'
                                  : 'ghost'
                              }
                              className="w-full justify-start h-10 mb-1"
                              asChild
                            >
                              <Link href={href}>
                                {/* O Link herda o gap-2 do Button: mr-2 + gap-2 dá os
                                    mesmos 16px dos itens com submenu (mr-4, sem gap). */}
                                <span
                                  className={cn(isOpen === false ? '' : 'mr-2')}
                                >
                                  <Icon size={18} />
                                </span>
                                <p
                                  className={cn(
                                    'max-w-[200px] truncate',
                                    isOpen === false
                                      ? '-translate-x-96 opacity-0'
                                      : 'translate-x-0 opacity-100'
                                  )}
                                >
                                  {label}
                                </p>
                              </Link>
                            </Button>
                          </TooltipTrigger>
                          {isOpen === false && (
                            <TooltipContent side="right">
                              {label}
                            </TooltipContent>
                          )}
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  ) : (
                    <div className="w-full" key={index}>
                      <CollapseMenuButton
                        icon={Icon}
                        label={label}
                        active={
                          active === undefined
                            ? href === '/'
                              ? pathname === href
                              : pathname.startsWith(href)
                            : active
                        }
                        submenus={submenus}
                        isOpen={isOpen}
                      />
                    </div>
                  )
              )}
            </li>
          ))}
          <li className="w-full grow flex items-end pb-2">
            <TooltipProvider disableHoverableContent>
              <Tooltip delayDuration={100}>
                <TooltipTrigger asChild>
                  <Button
                    onClick={handleLogout}
                    variant="outline"
                    className="w-full justify-center h-10 mt-5"
                    disabled={logoutLoading}
                  >
                    <span className={cn(isOpen === false ? '' : '')}>
                      <LogOut size={18} />
                    </span>
                    <p
                      className={cn(
                        'whitespace-nowrap',
                        isOpen === false ? 'opacity-0 hidden' : 'opacity-100'
                      )}
                    >
                      {logoutLoading ? 'Saindo...' : 'Sair'}
                    </p>
                  </Button>
                </TooltipTrigger>
                {isOpen === false && (
                  <TooltipContent side="right">
                    {logoutLoading ? 'Saindo...' : 'Sair'}
                  </TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          </li>
        </ul>
      </nav>
    </ScrollArea>
  )
}
