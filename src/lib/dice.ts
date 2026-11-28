import type { RollDie, RollResult, RollTerm } from './types'

export type Rng = (sides: number) => number

export const cryptoRng: Rng = (sides) => {
  // Unbiased integer in [1, sides] using rejection sampling.
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / sides) * sides
  let n: number
  do {
    crypto.getRandomValues(buf)
    n = buf[0]
  } while (n >= limit)
  return (n % sides) + 1
}

const MAX_DICE = 100
const MAX_SIDES = 1000

export class DiceError extends Error {}

const TERM_RE = /^(\d*)d(\d+|%)(?:(kh|kl|dh|dl|k|d)(\d+))?$/

/**
 * Parses and rolls standard dice notation, e.g.
 *   1d20+5, 2d20kh1+3 (advantage), 2d20kl1 (disadvantage), 4d6dl1, 1d8+1d6+2, d%
 */
export function roll(expression: string, rng: Rng = cryptoRng): RollResult {
  const expr = expression.toLowerCase().replace(/\s+/g, '')
  if (!expr) throw new DiceError('Expressão vazia')

  const parts = expr.match(/[+-]?[^+-]+/g)
  if (!parts || parts.join('') !== expr) throw new DiceError(`Expressão inválida: ${expression}`)

  let diceCount = 0
  const terms: RollTerm[] = parts.map((raw) => {
    const sign: 1 | -1 = raw.startsWith('-') ? -1 : 1
    const body = raw.replace(/^[+-]/, '')
    if (/^\d+$/.test(body)) {
      return { kind: 'const', sign, text: body, value: sign * Number(body) }
    }
    const m = TERM_RE.exec(body)
    if (!m) throw new DiceError(`Não entendi "${body}"`)
    const count = m[1] === '' ? 1 : Number(m[1])
    const sides = m[2] === '%' ? 100 : Number(m[2])
    if (count < 1 || count > MAX_DICE) throw new DiceError(`Quantidade de dados entre 1 e ${MAX_DICE}`)
    if (sides < 2 || sides > MAX_SIDES) throw new DiceError(`Faces entre 2 e ${MAX_SIDES}`)
    diceCount += count
    if (diceCount > MAX_DICE) throw new DiceError(`No máximo ${MAX_DICE} dados por rolagem`)

    const dice: RollDie[] = Array.from({ length: count }, () => ({
      sides,
      value: rng(sides),
      dropped: false,
    }))

    if (m[3]) {
      const op = m[3] === 'k' ? 'kh' : m[3] === 'd' ? 'dl' : m[3]
      const n = Number(m[4])
      if (n > count) throw new DiceError(`Não dá pra ${op.startsWith('k') ? 'manter' : 'descartar'} ${n} de ${count} dados`)
      // order indices by value
      const order = dice.map((_, i) => i).sort((a, b) => dice[a].value - dice[b].value)
      let dropIdx: number[]
      if (op === 'kh') dropIdx = order.slice(0, count - n)
      else if (op === 'kl') dropIdx = order.slice(n)
      else if (op === 'dh') dropIdx = order.slice(count - n)
      else dropIdx = order.slice(0, n) // dl
      for (const i of dropIdx) dice[i].dropped = true
    }

    const sum = dice.reduce((s, d) => s + (d.dropped ? 0 : d.value), 0)
    return { kind: 'dice', sign, text: body, dice, value: sign * sum }
  })

  const total = terms.reduce((s, t) => s + t.value, 0)

  let crit: RollResult['crit'] = null
  const diceTerms = terms.filter((t) => t.kind === 'dice')
  if (diceTerms.length === 1) {
    const kept = diceTerms[0].dice!.filter((d) => !d.dropped)
    if (kept.length === 1 && kept[0].sides === 20) {
      if (kept[0].value === 20) crit = 'success'
      else if (kept[0].value === 1) crit = 'fail'
    }
  }

  return { expression: expression.trim(), terms, total, crit }
}

/** "+3" / "-1" / "" helper for modifiers */
export function fmtMod(n: number): string {
  if (n === 0) return ''
  return n > 0 ? `+${n}` : `${n}`
}
