import { MenuIcon } from 'lucide-react'
import Link from 'next/link'

import { Menu } from '@/components/admin-panel/menu'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { PrefLogo } from '../icons/pref-logo'

export function SheetMenu() {
  return (
    <Sheet>
      <SheetTrigger className="lg:hidden" asChild>
        <Button className="h-8" variant="outline" size="icon">
          <MenuIcon size={20} />
        </Button>
      </SheetTrigger>
      <SheetContent
        className="sm:w-72 px-3 h-full flex flex-col min-h-0"
        side="left"
      >
        <SheetHeader className="p-0 pt-2">
          <Link href="/" className="flex items-center gap-2 mx-1 mb-1 pr-8">
            <PrefLogo fill="var(--primary)" className="w-20 h-auto shrink-0" />
            <SheetTitle className="font-bold text-lg whitespace-nowrap">
              Portal interno
            </SheetTitle>
          </Link>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto">
          <Menu isOpen compactTop />
        </div>
      </SheetContent>
    </Sheet>
  )
}
