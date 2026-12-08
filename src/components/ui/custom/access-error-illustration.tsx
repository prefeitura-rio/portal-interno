import darkIllustration from '@/assets/access-error-dark.webp'
import lightIllustration from '@/assets/access-error-light.webp'
import Image from 'next/image'

export function AccessErrorIllustration() {
  return (
    <div className="mb-4 h-[min(328px,50vh)] md:mb-8">
      <Image
        src={lightIllustration}
        alt=""
        className="h-full w-full object-contain dark:hidden"
        unoptimized
      />
      <Image
        src={darkIllustration}
        alt=""
        className="hidden h-full w-full object-contain dark:block"
        unoptimized
      />
    </div>
  )
}
