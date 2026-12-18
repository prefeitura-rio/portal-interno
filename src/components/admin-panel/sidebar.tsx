'use client'
import { Menu } from '@/components/admin-panel/menu'
import { SidebarToggle } from '@/components/admin-panel/sidebar-toggle'
import { useSidebar } from '@/hooks/use-sidebar'
import { useStore } from '@/hooks/use-store'
import { cn } from '@/lib/utils'
import Link from 'next/link'
import { PrefLogo } from '../icons/pref-logo'

export function Sidebar() {
  const sidebar = useStore(useSidebar, x => x)
  if (!sidebar) return null
  const { isOpen, toggleOpen, getOpenState, setIsHover, settings } = sidebar
  return (
    <aside
      className={cn(
        'fixed top-0 left-0 z-20 h-screen -translate-x-full lg:translate-x-0 transition-[width] ease-in-out duration-300',
        !getOpenState() ? 'w-[90px]' : 'w-72',
        settings.disabled && 'hidden'
      )}
    >
      <SidebarToggle isOpen={isOpen} setIsOpen={toggleOpen} />
      <div
        onMouseEnter={() => setIsHover(true)}
        onMouseLeave={() => setIsHover(false)}
        className="relative h-full flex flex-col min-h-0 overflow-x-hidden px-3 pt-2 shadow-md dark:shadow-zinc-800"
      >
        <Link
          href="/"
          className={cn(
            'flex shrink-0 items-center gap-2 mx-1 mb-1 transition-transform ease-in-out duration-300',
            !getOpenState() ? 'translate-x-1 justify-center' : 'translate-x-0'
          )}
        >
          <PrefLogo
            fill="var(--primary)"
            className={cn(
              'h-auto shrink-0 transition-[width] ease-in-out duration-300',
              !getOpenState() ? 'w-10' : 'w-20'
            )}
          />
          <h1
            className={cn(
              'font-bold text-lg whitespace-nowrap shrink-0 transition-[transform,opacity,display] ease-in-out duration-300',
              !getOpenState()
                ? '-translate-x-96 opacity-0 hidden'
                : 'translate-x-0 opacity-100'
            )}
          >
            Portal interno
          </h1>
        </Link>
        <Menu isOpen={getOpenState()} />
      </div>
    </aside>
  )
}
