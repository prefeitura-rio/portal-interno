import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

// DEV-1124: a inscrição manual de candidato (NewCandidateDialog e
// NewCandidateForm) roda no navegador e não pode mandar dados pessoais do
// cidadão (CPF, nome, e-mail, respostas às perguntas da vaga, candidatura
// devolvida pelo BFF) para o console. Mesmo padrão das DEV-911 (hook
// useCandidatos) e DEV-21 (BFF de candidaturas). Dados sintéticos.

const COMPONENTS = '../../app/(private)/(app)/gorio/empregabilidade/components/'
const COMPONENT_FILES = ['new-candidate-form.tsx', 'new-candidate-dialog.tsx']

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

const NOISY_METHODS = /^(log|info|debug|trace|table|dir)$/
const PERSONAL_DATA =
  /\b(data|result|response|body|payload|values|cpf|nome|email|candidatura|respostas\w*|informacoesComplementares)\b/i

/** O que, no código-fonte, grava dado do formulário ou da candidatura no console. */
function violations(source: string): string[] {
  const code = stripLiterals(source)
  const calls = consoleCalls(code)
  const found: string[] = []
  for (const call of calls) {
    const text = `console.${call.method}(${call.args.trim()})`
    if (NOISY_METHODS.test(call.method)) found.push(`log em produção: ${text}`)
    else if (PERSONAL_DATA.test(call.args)) found.push(`dado pessoal: ${text}`)
    else if (!/^'',\s*(error|err)$/.test(call.args.trim()))
      found.push(`argumento além do erro capturado: ${text}`)
  }
  // `const log = console.log`, `console['log']`: uso que o scan não enxerga
  const references = code.match(/\bconsole\b/g)?.length ?? 0
  if (references !== calls.length)
    found.push('referência a console fora de uma chamada console.<método>(...)')
  return found
}

describe('logs da inscrição manual de candidato (DEV-1124)', () => {
  for (const file of COMPONENT_FILES) {
    const source = readFileSync(
      new URL(`${COMPONENTS}${file}`, import.meta.url),
      'utf8'
    )

    test(`${file}: nenhum console.* grava CPF, nome, e-mail, respostas ou a candidatura`, () => {
      assert.deepEqual(violations(source), [])
    })
  }

  test('o formulário continua registrando só o erro capturado do envio', () => {
    const source = readFileSync(
      new URL(`${COMPONENTS}new-candidate-form.tsx`, import.meta.url),
      'utf8'
    )
    const calls = consoleCalls(stripLiterals(source))
    assert.equal(calls.length, 1)
    assert.equal(calls[0].method, 'error')
    assert.match(calls[0].args.trim(), /^'',\s*error$/)
  })

  test('o teste pega o log que a DEV-1124 removeu (controle negativo)', () => {
    const antes = `
      const handleSubmit = async (data: FormData) => {
        console.log('Submitting candidatura:', {
          cpf: cleanCPF(data.cpf),
          nome: data.nome,
          email: data.email || undefined,
          id_vaga: vagaId,
          respostas_info_complementares: respostasFiltradas,
        })
        const result = await response.json()
        console.log('Candidatura created successfully:', result)
        console.log(\`candidato \${data.nome}\`)
        const log = console.log
        console.debug(informacoesComplementares)
        console.error('Error submitting form:', error, data)
      }
    `
    const achados = violations(antes)
    assert.ok(achados.length >= 6, achados.join('\n'))
    assert.ok(achados.some(item => item.includes('result')))
    assert.ok(achados.some(item => item.includes('data.nome')))
    assert.ok(achados.some(item => item.includes('fora de uma chamada')))
  })

  test('console.error com o erro capturado e nada mais é aceito', () => {
    assert.deepEqual(
      violations("try {} catch (error) { console.error('falha', error) }"),
      []
    )
  })
})
