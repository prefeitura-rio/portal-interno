import { useId } from 'react'

interface IconProps extends React.SVGProps<SVGSVGElement> {}

/**
 * Ícone do modo de ordenação "Ranking" (Figma: `icons8-ai`). O degradê é do
 * próprio ícone e não segue a cor do texto. Os ids vêm de `useId` porque o
 * ícone aparece mais de uma vez na mesma página (gatilho e opção do select).
 */
export function RankingIcon(props: IconProps) {
  const id = useId()
  const grandeId = `${id}-grande`
  const pequenaId = `${id}-pequena`

  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M11.3742 15.7658L10.4846 17.8034C10.143 18.5866 9.05898 18.5866 8.71658 17.8034L7.82698 15.7658C7.03498 13.9522 5.61018 12.509 3.83258 11.7202L1.38458 10.6338C0.606181 10.2882 0.606181 9.15538 1.38458 8.80978L3.75658 7.75698C5.57978 6.94738 7.03018 5.45058 7.80858 3.57618L8.70938 1.40498C9.04378 0.599381 10.1574 0.599381 10.4918 1.40498L11.3926 3.57618C12.171 5.45138 13.6214 6.94818 15.4446 7.75698L17.8166 8.80978C18.595 9.15538 18.595 10.2882 17.8166 10.6338L15.3678 11.721C13.591 12.5098 12.1654 13.953 11.3742 15.7658Z"
        fill={`url(#${grandeId})`}
      />
      <path
        d="M19.585 22.2369L19.3138 22.8585C19.1154 23.3137 18.485 23.3137 18.2866 22.8585L18.0154 22.2369C17.5322 21.1289 16.661 20.2465 15.5746 19.7633L14.7394 19.3921C14.2874 19.1913 14.2874 18.5345 14.7394 18.3337L15.5282 17.9833C16.6426 17.4881 17.529 16.5729 18.0042 15.4273L18.2826 14.7553C18.477 14.2873 19.1242 14.2873 19.3178 14.7553L19.5962 15.4273C20.0714 16.5729 20.9578 17.4881 22.0722 17.9833L22.861 18.3337C23.313 18.5345 23.313 19.1913 22.861 19.3921L22.0258 19.7633C20.9394 20.2465 20.0682 21.1289 19.585 22.2369Z"
        fill={`url(#${pequenaId})`}
      />
      <defs>
        <linearGradient
          id={grandeId}
          x1="9.60058"
          y1="0.800781"
          x2="9.60058"
          y2="18.3908"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#0084D1" />
          <stop offset="1" stopColor="#B903B3" />
        </linearGradient>
        <linearGradient
          id={pequenaId}
          x1="18.8002"
          y1="14.4043"
          x2="18.8002"
          y2="23.1999"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#0084D1" />
          <stop offset="1" stopColor="#B903B3" />
        </linearGradient>
      </defs>
    </svg>
  )
}
