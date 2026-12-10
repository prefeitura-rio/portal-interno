import { z } from 'zod'

// Roda no navegador antes de qualquer código da aplicação (inclusive antes dos
// módulos que montam schemas). O Zod 4 testa se `new Function` é permitido,
// para compilar os schemas; a CSP do portal não libera `unsafe-eval`
// (DEV-1072), então o teste cai no `catch`, mas o navegador ainda registra uma
// violação (`securitypolicyviolation`) no console. Com `jitless` o Zod nem
// tenta e valida pelo caminho comum, sem eval. O BFF (servidor) não passa por
// aqui e continua com a compilação.
z.config({ jitless: true })
