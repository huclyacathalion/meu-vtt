import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ChatPanel } from '../components/ChatPanel'
import { MapCanvas } from '../components/MapCanvas'
import { MapPanel, TokensPanel } from '../components/SidePanels'
import { TokenEditor } from '../components/TokenEditor'
import { backend } from '../lib/backend'
import { snapToGrid } from '../lib/grid'
import { reducer } from '../lib/store'
import type { Room, RoomConnection, Token } from '../lib/types'
import { initials } from '../lib/util'

type Tab = 'chat' | 'tokens' | 'map'

export function RoomPage({ room: initialRoom }: { room: Room }) {
  const [state, dispatch] = useReducer(reducer, null)
  const [me, setMe] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ text: string; err: boolean } | null>(null)
  const [tab, setTab] = useState<Tab>('chat')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focus, setFocus] = useState<{ x: number; y: number; n: number } | null>(null)
  const viewCenter = useRef({ x: 0, y: 0 })
  const conn = useRef<RoomConnection | null>(null)

  useEffect(() => {
    const c = backend.connect(initialRoom.id, dispatch)
    conn.current = c
    Promise.all([c.load(), backend.userId()])
      .then(([snapshot, uid]) => {
        setMe(uid)
        dispatch({ type: 'init', snapshot })
      })
      .catch((e: Error) => setLoadError(e.message))
    return () => c.close()
  }, [initialRoom.id])

  const showToast = useCallback((text: string, err = false) => {
    setToast({ text, err })
    setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3000)
  }, [])

  /** Runs a backend call and surfaces failures as a toast. */
  const run = useCallback(
    async <T,>(p: Promise<T>): Promise<T | undefined> => {
      try {
        return await p
      } catch (e) {
        showToast((e as Error).message, true)
        return undefined
      }
    },
    [showToast],
  )

  const isGM = !!state && !!me && state.room.gm_id === me
  const myMember = state && me ? state.members[me] : undefined

  const tokens = useMemo(() => (state ? Object.values(state.tokens).filter((t) => isGM || !t.hidden) : []), [state, isGM])
  const messages = useMemo(
    () => (state ? state.messages.filter((m) => !m.whisper_gm || isGM || m.user_id === me) : []),
    [state, isGM, me],
  )
  const selected = selectedId && state ? state.tokens[selectedId] : undefined
  useEffect(() => {
    if (selectedId && state && !state.tokens[selectedId]) setSelectedId(null)
  }, [selectedId, state])

  const stateRef = useRef(state)
  stateRef.current = state

  const onMove = useCallback(
    (id: string, x: number, y: number, final: boolean) => {
      const c = conn.current
      const t = stateRef.current?.tokens[id]
      if (!c || !t) return
      dispatch({ type: 'tokenMove', id, x, y })
      c.moveTokenLive(id, x, y)
      if (final) run(c.updateToken({ ...t, x, y }))
    },
    [run],
  )

  if (loadError)
    return (
      <div className="center-screen">
        <div className="col">
          <span className="error">{loadError}</span>
          <a href="#/">Voltar ao início</a>
        </div>
      </div>
    )
  if (!state || !me) return <div className="center-screen">Entrando na mesa…</div>

  const { room } = state
  const members = Object.values(state.members)

  const createToken = (name: string, ownerId: string | null) => {
    const owner = ownerId ? state.members[ownerId] : undefined
    const p = snapToGrid(room, 1, viewCenter.current.x, viewCenter.current.y)
    const t: Token = {
      id: crypto.randomUUID(),
      room_id: room.id,
      name,
      x: p.x,
      y: p.y,
      size: 1,
      color: owner?.color ?? '#d65a5a',
      image_url: null,
      owner_id: ownerId,
      hidden: false,
      hp: null,
      hp_max: null,
    }
    run(conn.current!.createToken(t))
    setSelectedId(t.id)
  }

  const copyInvite = async () => {
    const url = `${location.origin}${location.pathname}#/mesa/${room.code}`
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link de convite copiado!')
    } catch {
      showToast(url)
    }
  }

  return (
    <div className="room">
      <header className="topbar">
        <a href="#/" title="Início" style={{ display: 'flex' }}>
          <img src="/d20.svg" width={26} alt="Início" />
        </a>
        <h2 className="grow">{room.name}</h2>
        <span className={`badge${isGM ? ' gm' : ''}`}>{isGM ? 'Mestre' : 'Jogador'}</span>
        <span className="code-chip hide-sm" title="Código da mesa">
          {room.code}
        </span>
        <button onClick={copyInvite}>Convidar</button>
        <div className="avatars">
          {members.map((m) => (
            <span key={m.user_id} className="avatar" style={{ background: m.color }} title={`${m.name}${m.role === 'gm' ? ' (mestre)' : ''}`}>
              {initials(m.name)}
            </span>
          ))}
        </div>
      </header>

      <main className="map-wrap">
        <MapCanvas
          room={room}
          tokens={tokens}
          me={me}
          isGM={isGM}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onMove={onMove}
          focus={focus}
          viewCenter={viewCenter}
        />
        {selected && (
          <TokenEditor
            key={selected.id}
            token={selected}
            members={members}
            isGM={isGM}
            me={me}
            onChange={(t) => run(conn.current!.updateToken(t))}
            onDelete={() => {
              run(conn.current!.deleteToken(selected.id))
              setSelectedId(null)
            }}
            onUpload={async (f) => (await run(conn.current!.uploadImage(f, 512))) ?? selected.image_url ?? ''}
            onClose={() => setSelectedId(null)}
          />
        )}
      </main>

      <aside className="side">
        <nav className="side-tabs">
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            Chat & Dados
          </button>
          <button className={tab === 'tokens' ? 'on' : ''} onClick={() => setTab('tokens')}>
            Tokens
          </button>
          {isGM && (
            <button className={tab === 'map' ? 'on' : ''} onClick={() => setTab('map')}>
              Mapa
            </button>
          )}
        </nav>
        <div className="side-body">
          {tab === 'chat' && (
            <ChatPanel
              messages={messages}
              members={state.members}
              me={me}
              isGM={isGM}
              onSend={async (m) => {
                await conn.current!.sendMessage({ ...m, author: myMember?.name ?? '?' })
              }}
            />
          )}
          {tab === 'tokens' && (
            <TokensPanel
              tokens={tokens}
              members={state.members}
              isGM={isGM}
              selectedId={selectedId}
              onSelect={(t) => {
                setSelectedId(t.id)
                setFocus((f) => ({ x: t.x, y: t.y, n: (f?.n ?? 0) + 1 }))
              }}
              onCreate={createToken}
            />
          )}
          {tab === 'map' && isGM && (
            <MapPanel
              room={room}
              onPatch={(p) => run(conn.current!.updateRoom(p))}
              onUpload={(f) => conn.current!.uploadImage(f, 4096)}
            />
          )}
        </div>
      </aside>

      {toast && <div className={`toast${toast.err ? ' err' : ''}`}>{toast.text}</div>}
    </div>
  )
}
