import { describe, expect, it } from 'vitest'
import { DiceError, roll, type Rng } from './dice'

/** Deterministic rng that returns values from a list in order. */
const seq = (...values: number[]): Rng => {
  let i = 0
  return () => values[i++ % values.length]
}

describe('roll', () => {
  it('rolls a simple die with modifier', () => {
    const r = roll('1d20+5', seq(12))
    expect(r.total).toBe(17)
    expect(r.crit).toBeNull()
  })

  it('accepts implicit count and spaces', () => {
    expect(roll(' d8 + 2 ', seq(3)).total).toBe(5)
  })

  it('handles advantage (kh1) and flags natural 20', () => {
    const r = roll('2d20kh1+3', seq(20, 4))
    expect(r.total).toBe(23)
    expect(r.crit).toBe('success')
    expect(r.terms[0].dice!.map((d) => d.dropped)).toEqual([false, true])
  })

  it('handles disadvantage (kl1) and flags natural 1', () => {
    const r = roll('2d20kl1', seq(15, 1))
    expect(r.total).toBe(1)
    expect(r.crit).toBe('fail')
  })

  it('drops lowest for 4d6dl1', () => {
    expect(roll('4d6dl1', seq(1, 5, 3, 6)).total).toBe(14)
  })

  it('supports multiple dice terms and subtraction', () => {
    expect(roll('1d8+1d6-2', seq(8, 6)).total).toBe(12)
  })

  it('does not flag crits when several dice are involved', () => {
    expect(roll('1d20+1d4', seq(20, 2)).crit).toBeNull()
  })

  it('treats d% as d100', () => {
    expect(roll('d%', seq(42)).terms[0].dice![0].sides).toBe(100)
  })

  it('rejects garbage', () => {
    expect(() => roll('abc')).toThrow(DiceError)
    expect(() => roll('')).toThrow(DiceError)
    expect(() => roll('1000d6')).toThrow(DiceError)
    expect(() => roll('2d20kh3')).toThrow(DiceError)
    expect(() => roll('1d20++2')).toThrow(DiceError)
  })

  it('crypto rng stays within range', () => {
    for (let i = 0; i < 500; i++) {
      const v = roll('1d6').total
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(6)
    }
  })
})
