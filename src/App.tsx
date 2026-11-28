import { useEffect, useState } from 'react'
import { backend } from './lib/backend'
import type { Room } from './lib/types'
import { Home } from './pages/Home'
import { RoomPage } from './pages/Room'

/** Tiny hash router: #/mesa/CODE opens a table, anything else is the home screen. */
function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export default function App() {
  const hash = useHashRoute()
  const m = /^#\/mesa\/([A-Za-z0-9]+)/.exec(hash)
  const code = m?.[1].toUpperCase()
  return code ? <RoomGate key={code} code={code} /> : <Home />
}

/** Opens the table if we're already a member; otherwise shows the join form with the code filled in. */
function RoomGate({ code }: { code: string }) {
  const [room, setRoom] = useState<Room | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    backend
      .findMyRoom(code)
      .then(setRoom)
      .catch((e: Error) => setError(e.message))
  }, [code])

  if (error)
    return (
      <div className="center-screen">
        <div className="col">
          <span className="error">{error}</span>
          <a href="#/">Voltar</a>
        </div>
      </div>
    )
  if (room === undefined) return <div className="center-screen">Carregando mesa…</div>
  if (room === null) return <Home inviteCode={code} onJoined={setRoom} />
  return <RoomPage room={room} />
}
