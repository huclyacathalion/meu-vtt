import { useRef, useState } from 'react'
import type { Member, Room, RoomPatch, Token } from '../lib/types'

interface TokensProps {
  tokens: Token[]
  members: Record<string, Member>
  isGM: boolean
  selectedId: string | null
  onSelect: (t: Token) => void
  onCreate: (name: string, ownerId: string | null) => void
}

export function TokensPanel({ tokens, members, isGM, selectedId, onSelect, onCreate }: TokensProps) {
  const [name, setName] = useState('')
  const players = Object.values(members).filter((m) => m.role === 'player')
  const withoutToken = players.filter((p) => !tokens.some((t) => t.owner_id === p.user_id))
  const sorted = [...tokens].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="pad col">
      {isGM && (
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              onCreate(name.trim() || 'Criatura', null)
              setName('')
            }}
          >
            <input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do token (ex.: Goblin)" maxLength={60} />
            <button className="primary">+ Token</button>
          </form>
          {withoutToken.length > 0 && (
            <div className="col" style={{ gap: 6 }}>
              <div className="section-title">Jogadores sem token</div>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {withoutToken.map((p) => (
                  <button key={p.user_id} onClick={() => onCreate(p.name, p.user_id)}>
                    <span className="dot" style={{ background: p.color, display: 'inline-block', verticalAlign: 'middle', marginRight: 6 }} />
                    Criar token de {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className="section-title">No mapa ({tokens.length})</div>
      {tokens.length === 0 && <div className="muted small">{isGM ? 'Crie um token acima.' : 'O mestre ainda não colocou tokens.'}</div>}
      <div className="list">
        {sorted.map((t) => (
          <button key={t.id} className={`list-item${t.id === selectedId ? ' on' : ''}`} onClick={() => onSelect(t)}>
            <span className="dot" style={{ background: t.color }} />
            <span className="grow">{t.name || 'Sem nome'}</span>
            {t.hidden && <span className="small muted">escondido</span>}
            <span className="small muted">{t.owner_id ? members[t.owner_id]?.name ?? '' : isGM ? 'mestre' : ''}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

interface MapProps {
  room: Room
  onPatch: (p: RoomPatch) => void
  onUpload: (file: File) => Promise<string>
}

export function MapPanel({ room, onPatch, onUpload }: MapProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="pad col">
      <div className="section-title">Imagem do mapa</div>
      <div className="row">
        <button className="primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
          {uploading ? 'Enviando…' : room.map_url ? 'Trocar mapa' : 'Enviar mapa'}
        </button>
        {room.map_url && (
          <button className="ghost" onClick={() => onPatch({ map_url: null })}>
            Remover
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="map-file"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setUploading(true)
          setError(null)
          try {
            onPatch({ map_url: await onUpload(f) })
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setUploading(false)
          }
        }}
      />
      {error && <div className="error small">{error}</div>}
      <div className="muted small">JPG, PNG ou WebP. Imagens grandes são reduzidas para até 4096 px.</div>

      <div className="section-title">Grade</div>
      <label className="check">
        <input type="checkbox" checked={room.grid_visible} onChange={(e) => onPatch({ grid_visible: e.target.checked })} />
        Mostrar grade
      </label>
      <NumberField label="Tamanho do quadrado (px)" value={room.grid_size} min={10} max={500} onCommit={(v) => onPatch({ grid_size: v })} />
      <div className="grid2">
        <NumberField label="Deslocar X" value={room.grid_offset_x} min={-500} max={500} onCommit={(v) => onPatch({ grid_offset_x: v })} />
        <NumberField label="Deslocar Y" value={room.grid_offset_y} min={-500} max={500} onCommit={(v) => onPatch({ grid_offset_y: v })} />
      </div>
      <div className="muted small">
        Dica: se o mapa já tem grade desenhada, ajuste o tamanho e o deslocamento até as linhas coincidirem. Cada quadrado vale 1,5 m (5 ft).
      </div>
    </div>
  )
}

function NumberField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft == null) return
    const n = Math.round(Number(draft))
    if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)))
    setDraft(null)
  }
  return (
    <label className="field">
      {label}
      <div className="row">
        <button type="button" onClick={() => onCommit(Math.max(min, value - 1))}>
          −
        </button>
        <input
          className="grow"
          type="number"
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <button type="button" onClick={() => onCommit(Math.min(max, value + 1))}>
          +
        </button>
      </div>
    </label>
  )
}
