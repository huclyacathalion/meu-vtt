import { useEffect, useRef, useState, type FormEvent } from 'react'
import { DiceError, roll } from '../lib/dice'
import type { Member, Message, RollResult } from '../lib/types'

interface Props {
  messages: Message[]
  members: Record<string, Member>
  me: string
  isGM: boolean
  onSend: (m: { kind: 'chat' | 'roll'; text: string; roll: RollResult | null; whisper_gm: boolean }) => Promise<void>
}

type Mode = 'normal' | 'adv' | 'dis'
const DICE = [4, 6, 8, 10, 12, 20, 100]

export function ChatPanel({ messages, members, me, isGM, onSend }: Props) {
  const [text, setText] = useState('')
  const [mod, setMod] = useState('')
  const [mode, setMode] = useState<Mode>('normal')
  const [secret, setSecret] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const doRoll = async (expression: string, label = '') => {
    setError(null)
    try {
      const r = roll(expression)
      await onSend({ kind: 'roll', text: label, roll: r, whisper_gm: secret })
    } catch (e) {
      setError(e instanceof DiceError ? e.message : (e as Error).message)
    }
  }

  const modNum = Number(mod) || 0
  const modStr = modNum > 0 ? `+${modNum}` : modNum < 0 ? `${modNum}` : ''

  const quick = (sides: number) => {
    if (sides === 20 && mode !== 'normal') return doRoll(`2d20${mode === 'adv' ? 'kh1' : 'kl1'}${modStr}`, mode === 'adv' ? 'Vantagem' : 'Desvantagem')
    return doRoll(`1d${sides}${modStr}`)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    const m = /^\/(?:r|roll|rolar)\s+(.+)$/i.exec(t)
    if (m) {
      // "/r 1d20+5 Ataque" → expression + optional label
      const [, rest] = m
      const sp = rest.match(/^(\S+)\s*(.*)$/)!
      await doRoll(sp[1], sp[2])
      setText('')
      return
    }
    setError(null)
    try {
      await onSend({ kind: 'chat', text: t, roll: null, whisper_gm: secret })
      setText('')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <div className="chat-log" ref={logRef} data-testid="chat-log">
        {messages.length === 0 && (
          <div className="muted small" style={{ textAlign: 'center', marginTop: 20 }}>
            Nenhuma mensagem ainda. Role um dado! 🎲
          </div>
        )}
        {messages.map((m) => (
          <MessageView key={m.id} m={m} color={members[m.user_id]?.color} mine={m.user_id === me} />
        ))}
      </div>

      <div className="dice-bar">
        <div className="dice-buttons">
          {DICE.map((d) => (
            <button key={d} onClick={() => quick(d)} title={`Rolar 1d${d}${modStr}`}>
              d{d}
            </button>
          ))}
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <div className="seg" title="Vale para o d20">
            <button className={mode === 'dis' ? 'on' : ''} onClick={() => setMode(mode === 'dis' ? 'normal' : 'dis')}>
              Desv.
            </button>
            <button className={mode === 'normal' ? 'on' : ''} onClick={() => setMode('normal')}>
              Normal
            </button>
            <button className={mode === 'adv' ? 'on' : ''} onClick={() => setMode(mode === 'adv' ? 'normal' : 'adv')}>
              Vant.
            </button>
          </div>
          <input
            value={mod}
            onChange={(e) => setMod(e.target.value.replace(/[^\d-]/g, ''))}
            placeholder="+mod"
            style={{ width: 62 }}
            aria-label="Modificador"
          />
          <label className="check small" title={isGM ? 'Só você vê' : 'Só você e o mestre veem'}>
            <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
            🔒 Secreta
          </label>
        </div>
        <form className="row" onSubmit={submit}>
          <input
            className="grow"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Mensagem ou /r 1d20+5 Ataque"
            maxLength={2000}
          />
          <button className="primary">Enviar</button>
        </form>
        {error && <div className="error small">{error}</div>}
      </div>
    </>
  )
}

function MessageView({ m, color, mine }: { m: Message; color?: string; mine: boolean }) {
  const time = new Date(m.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return (
    <div className={`msg${m.whisper_gm ? ' whisper' : ''}`} data-testid="msg">
      <div className="msg-head">
        <b style={{ color: color ?? 'inherit' }}>{m.author}</b>
        {m.whisper_gm && <span className="muted">🔒 {mine ? 'secreta' : 'para o mestre'}</span>}
        <span className="time">{time}</span>
      </div>
      {m.kind === 'roll' && m.roll ? <RollView r={m.roll} label={m.text} /> : <div>{m.text}</div>}
    </div>
  )
}

function RollView({ r, label }: { r: RollResult; label: string }) {
  const critCls = r.crit === 'success' ? ' crit-success' : r.crit === 'fail' ? ' crit-fail' : ''
  return (
    <div>
      <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
        <span className={`roll-total${critCls}`} data-testid="roll-total">
          {r.total}
        </span>
        <span className="col" style={{ gap: 0 }}>
          {label && <span className="roll-label">{label}</span>}
          <span className="roll-expr">{r.expression}</span>
        </span>
        {r.crit === 'success' && <span style={{ color: 'var(--ok)', fontWeight: 600 }}>CRÍTICO!</span>}
        {r.crit === 'fail' && <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Falha crítica</span>}
      </div>
      <div className="dice-list">
        {r.terms.map((t, i) => (
          <span key={i} className="row" style={{ gap: 4 }}>
            {(i > 0 || t.sign < 0) && <span className="muted">{t.sign < 0 ? '−' : '+'}</span>}
            {t.kind === 'const' ? (
              <span>{Math.abs(t.value)}</span>
            ) : (
              t.dice!.map((d, j) => (
                <span
                  key={j}
                  className={`die${d.dropped ? ' dropped' : ''}${d.value === d.sides ? ' max' : d.value === 1 ? ' min' : ''}`}
                  title={`d${d.sides}`}
                >
                  {d.value}
                </span>
              ))
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
