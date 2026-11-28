import { useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Room } from '../lib/types'

const NAME_KEY = 'vtt-name'

function loadName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

interface Props {
  /** Set when arriving from an invite link. */
  inviteCode?: string
  onJoined?: (room: Room) => void
}

export function Home({ inviteCode, onJoined }: Props) {
  const [tab, setTab] = useState<'join' | 'create'>(inviteCode ? 'join' : 'create')
  const [name, setName] = useState(loadName)
  const [roomName, setRoomName] = useState('')
  const [code, setCode] = useState(inviteCode ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      try {
        localStorage.setItem(NAME_KEY, name.trim())
      } catch {
        /* ignore */
      }
      const room =
        tab === 'create'
          ? await backend.createRoom(roomName.trim(), name.trim())
          : await backend.joinRoom(code.trim().toUpperCase(), name.trim())
      if (onJoined && room.code === inviteCode) onJoined(room)
      window.location.hash = `#/mesa/${room.code}`
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const valid = name.trim().length > 0 && (tab === 'create' ? roomName.trim().length > 0 : code.trim().length >= 4)

  return (
    <div className="home">
      <form className="home-card" onSubmit={submit}>
        <h1>
          <img src="/d20.svg" alt="" /> Meu VTT
        </h1>

        {inviteCode ? (
          <p className="muted" style={{ margin: 0 }}>
            Você foi convidado para a mesa <span className="code-chip">{inviteCode}</span>
          </p>
        ) : (
          <div className="tabs">
            <button type="button" className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
              Criar mesa (mestre)
            </button>
            <button type="button" className={tab === 'join' ? 'active' : ''} onClick={() => setTab('join')}>
              Entrar numa mesa
            </button>
          </div>
        )}

        <label className="field">
          Seu nome
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Ex.: Ana" autoFocus />
        </label>

        {tab === 'create' ? (
          <label className="field">
            Nome da mesa
            <input
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              maxLength={80}
              placeholder="Ex.: A Mina Perdida de Phandelver"
            />
          </label>
        ) : (
          !inviteCode && (
            <label className="field">
              Código da mesa
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="Ex.: K7QX2M"
                style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '0.15em' }}
              />
            </label>
          )
        )}

        {error && <div className="error">{error}</div>}

        <button className="primary" disabled={!valid || busy}>
          {busy ? 'Aguarde…' : tab === 'create' ? 'Criar mesa' : 'Entrar'}
        </button>

        {backend.mode === 'local' && (
          <div className="banner">
            <b>Modo local (demonstração).</b> Os dados ficam só neste navegador. Cada aba é um usuário diferente: crie a
            mesa numa aba e abra o convite em outra para testar como jogador. Para jogar com amigos, configure o
            Supabase (veja o README).
          </div>
        )}
      </form>
    </div>
  )
}
