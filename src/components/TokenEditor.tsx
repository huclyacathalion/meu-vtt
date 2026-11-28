import { useEffect, useRef, useState } from 'react'
import { SIZE_OPTIONS } from '../lib/grid'
import type { Member, Token } from '../lib/types'
import { PLAYER_COLORS } from '../lib/util'

interface Props {
  token: Token
  members: Member[]
  isGM: boolean
  me: string
  onChange: (t: Token) => void
  onDelete: () => void
  onUpload: (file: File) => Promise<string>
  onClose: () => void
}

const EXTRA_COLORS = ['#888888', '#2b2b2b', '#f0f0f0']

/** Floating editor for the selected token. GM edits everything; the owner edits HP only. */
export function TokenEditor({ token, members, isGM, me, onChange, onDelete, onUpload, onClose }: Props) {
  const isOwner = token.owner_id === me
  const [name, setName] = useState(token.name)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => setName(token.name), [token.id, token.name])

  const set = (patch: Partial<Token>) => onChange({ ...token, ...patch })
  const owner = members.find((m) => m.user_id === token.owner_id)

  if (!isGM && !isOwner) {
    return (
      <div className="token-editor">
        <div className="row">
          <h3 className="grow">{token.name || 'Token'}</h3>
          <button className="ghost" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>
        <span className="muted small">{owner ? `Controlado por ${owner.name}` : 'Controlado pelo mestre'}</span>
      </div>
    )
  }

  const num = (v: string) => (v.trim() === '' ? null : Math.trunc(Number(v)) || 0)

  return (
    <div className="token-editor" data-testid="token-editor">
      <div className="row">
        <h3 className="grow">{isGM ? 'Editar token' : token.name}</h3>
        <button className="ghost" onClick={onClose} aria-label="Fechar">
          ✕
        </button>
      </div>

      {isGM && (
        <>
          <label className="field">
            Nome
            <input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name !== token.name && set({ name })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>

          <div className="field">
            <span className="muted small">Cor</span>
            <div className="swatches">
              {[...PLAYER_COLORS, ...EXTRA_COLORS].map((c) => (
                <button
                  key={c}
                  className={`swatch${token.color === c ? ' on' : ''}`}
                  style={{ background: c }}
                  onClick={() => set({ color: c })}
                  aria-label={`Cor ${c}`}
                />
              ))}
            </div>
          </div>

          <div className="grid2">
            <label className="field">
              Tamanho
              <select value={token.size} onChange={(e) => set({ size: Number(e.target.value) })}>
                {SIZE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Controlado por
              <select value={token.owner_id ?? ''} onChange={(e) => set({ owner_id: e.target.value || null })}>
                <option value="">Mestre</option>
                {members
                  .filter((m) => m.role === 'player')
                  .map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <div className="row">
            <button onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? 'Enviando…' : token.image_url ? 'Trocar imagem' : 'Colocar imagem'}
            </button>
            {token.image_url && (
              <button className="ghost small" onClick={() => set({ image_url: null })}>
                Remover
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                setUploading(true)
                try {
                  set({ image_url: await onUpload(f) })
                } finally {
                  setUploading(false)
                }
              }}
            />
          </div>

          <label className="check">
            <input type="checkbox" checked={token.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
            Escondido dos jogadores
          </label>
        </>
      )}

      <div className="grid2">
        <label className="field">
          PV atual
          <input
            type="number"
            value={token.hp ?? ''}
            onChange={(e) => set({ hp: num(e.target.value) })}
            data-testid="hp-input"
          />
        </label>
        <label className="field">
          PV máximo
          <input
            type="number"
            value={token.hp_max ?? ''}
            disabled={!isGM}
            onChange={(e) => set({ hp_max: num(e.target.value) })}
          />
        </label>
      </div>
      <div className="row">
        {[-10, -5, -1, +1, +5].map((d) => (
          <button key={d} className="small grow" style={{ padding: '4px 0' }} onClick={() => set({ hp: (token.hp ?? 0) + d })}>
            {d > 0 ? `+${d}` : d}
          </button>
        ))}
      </div>

      {isGM && (
        <button className="danger" onClick={onDelete}>
          Apagar token
        </button>
      )}
    </div>
  )
}
