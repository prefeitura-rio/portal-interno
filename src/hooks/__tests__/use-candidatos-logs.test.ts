import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

// DEV-911: o hook useCandidatos roda no navegador e não pode mandar dados
// pessoais dos candidatos (CPF, e-mail, telefone, data de nascimento,
// currículo, texto livre da busca) para o console.

const hookSource = readFileSync(
  new URL('../use-candidatos.ts', import.meta.url),
  'utf8'
)

/** Remove strings, template literals e comentários, mantendo só o código. */
function stripLiterals(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/`(?:\\[\s\S]|\$\{[^}]*\}|[^`\\])*`/g, literal => {
      const expressions = literal.match(/\$\{[^}]*\}/g) ?? []
      return ` ${expressions.join(' ')} `
    })
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
}

interface ConsoleCall {
  method: string
  args: string
}

/** Método e argumentos (já sem literais) de cada chamada console.<método>(...). */
function consoleCalls(code: string): ConsoleCall[] {
  const calls: ConsoleCall[] = []
  const pattern = /console\.(\w+)\s*\(/g
  let match = pattern.exec(code)
  while (match !== null) {
    let depth = 1
    let index = match.index + match[0].length
    const start = index
    while (index < code.length && depth > 0) {
      if (code[index] === '(') depth++
      if (code[index] === ')') depth--
      index++
    }
    calls.push({ method: match[1], args: code.slice(start, index - 1) })
    match = pattern.exec(code)
  }
  return calls
}

const calls = consoleCalls(stripLiterals(hookSource))

describe('logs do hook useCandidatos (DEV-911)', () => {
  test('não há console.log, console.info nem console.debug no hook', () => {
    for (const call of calls) {
      assert.doesNotMatch(
        call.method,
        /^(log|info|debug|trace|table|dir)$/,
        `console.${call.method}(${call.args})`
      )
    }
  })

  test('nenhum console.* loga a resposta, os parâmetros ou o identificador', () => {
    const forbidden =
      /\b(data|params|filters|search|candidatos?|candidatoId|cpfs?|email|phone|curriculo_snapshot|body)\b/i
    for (const call of calls) {
      assert.doesNotMatch(
        call.args,
        forbidden,
        `console.${call.method}(${call.args})`
      )
    }
  })

  test('os console.error que restam logam só o erro capturado', () => {
    for (const call of calls) {
      assert.equal(call.method, 'error', `console.${call.method}`)
      assert.match(
        call.args.trim(),
        /^'',\s*err$/,
        `console.error(${call.args})`
      )
    }
  })
})
