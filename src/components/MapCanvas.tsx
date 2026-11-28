import type Konva from 'konva'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Circle, Group, Image as KImage, Layer, Line, Rect, Shape, Stage, Text } from 'react-konva'
import useImage from 'use-image'
import { distanceFeet, snapToGrid } from '../lib/grid'
import type { Room, Token } from '../lib/types'
import { initials, throttle } from '../lib/util'

const DEFAULT_COLS = 30
const DEFAULT_ROWS = 20
const MIN_SCALE = 0.1
const MAX_SCALE = 5

interface Props {
  room: Room
  tokens: Token[]
  me: string
  isGM: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** Called continuously while dragging (final=false) and once on drop (final=true). */
  onMove: (id: string, x: number, y: number, final: boolean) => void
  /** Increment `n` to centre the view on a point. */
  focus: { x: number; y: number; n: number } | null
  /** Kept up to date with the map point at the centre of the screen. */
  viewCenter: MutableRefObject<{ x: number; y: number }>
}

interface Drag {
  id: string
  fromX: number
  fromY: number
  x: number
  y: number
}

export function MapCanvas({ room, tokens, me, isGM, selectedId, onSelect, onMove, focus, viewCenter }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [mapImg, mapStatus] = useImage(room.map_url ?? '', 'anonymous')

  const g = room.grid_size
  const mapW = room.map_url && mapImg ? mapImg.width : DEFAULT_COLS * g
  const mapH = room.map_url && mapImg ? mapImg.height : DEFAULT_ROWS * g

  // Track container size
  useEffect(() => {
    const el = wrapRef.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const fit = () => {
    const pad = 40
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((size.w - pad) / mapW, (size.h - pad) / mapH)))
    setView({ scale, x: (size.w - mapW * scale) / 2, y: (size.h - mapH * scale) / 2 })
  }

  // Fit when the map (or its loaded size) changes, and on first real container size.
  const fitKey = `${room.map_url}|${mapW}x${mapH}|${size.w > 0 && size.h > 0}`
  const lastFit = useRef('')
  useEffect(() => {
    if (room.map_url && mapStatus === 'loading') return
    if (lastFit.current === fitKey || size.w < 50) return
    lastFit.current = fitKey
    fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, mapStatus])

  useEffect(() => {
    if (!focus) return
    setView((v) => ({ ...v, x: size.w / 2 - focus.x * v.scale, y: size.h / 2 - focus.y * v.scale }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n])

  const zoomAt = (factor: number, px: number, py: number) => {
    setView((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor))
      const mx = (px - v.x) / v.scale
      const my = (py - v.y) / v.scale
      return { scale, x: px - mx * scale, y: py - my * scale }
    })
  }

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault()
    const p = stageRef.current!.getPointerPosition()!
    zoomAt(e.evt.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y)
  }

  viewCenter.current = { x: (size.w / 2 - view.x) / view.scale, y: (size.h / 2 - view.y) / view.scale }

  const liveMove = useMemo(() => throttle((id: string, x: number, y: number) => onMove(id, x, y, false), 50), [onMove])

  // Sort so the selected token renders on top, and big ones under small ones.
  const ordered = [...tokens].sort((a, b) => (a.id === selectedId ? 1 : b.id === selectedId ? -1 : b.size - a.size))

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        x={view.x}
        y={view.y}
        scaleX={view.scale}
        scaleY={view.scale}
        draggable
        onWheel={onWheel}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }))
        }}
        onMouseDown={(e) => {
          if (e.target === stageRef.current || e.target.name() === 'bg') onSelect(null)
        }}
        onTouchStart={(e) => {
          if (e.target === stageRef.current || e.target.name() === 'bg') onSelect(null)
        }}
      >
        <Layer listening={true}>
          {room.map_url && mapImg ? (
            <KImage name="bg" image={mapImg} width={mapW} height={mapH} />
          ) : (
            <Rect name="bg" width={mapW} height={mapH} fill="#1f1b24" />
          )}
          {room.grid_visible && (
            <Shape
              listening={false}
              sceneFunc={(ctx) => {
                ctx.beginPath()
                const ox = ((room.grid_offset_x % g) + g) % g
                const oy = ((room.grid_offset_y % g) + g) % g
                for (let x = ox; x <= mapW; x += g) {
                  ctx.moveTo(x, 0)
                  ctx.lineTo(x, mapH)
                }
                for (let y = oy; y <= mapH; y += g) {
                  ctx.moveTo(0, y)
                  ctx.lineTo(mapW, y)
                }
                ctx.strokeStyle = 'rgba(255,255,255,0.18)'
                ctx.lineWidth = 1 / view.scale
                ctx.stroke()
              }}
            />
          )}
        </Layer>

        <Layer>
          {ordered.map((t) => (
            <TokenNode
              key={t.id}
              token={t}
              grid={g}
              selected={t.id === selectedId}
              draggable={isGM || t.owner_id === me}
              showHp={isGM || t.owner_id === me}
              onSelect={() => onSelect(t.id)}
              onDragStart={(x, y) => setDrag({ id: t.id, fromX: x, fromY: y, x, y })}
              onDragMove={(x, y) => {
                setDrag((d) => (d ? { ...d, x, y } : d))
                liveMove(t.id, x, y)
              }}
              onDragEnd={(x, y, free) => {
                setDrag(null)
                const p = free ? { x, y } : snapToGrid(room, t.size, x, y)
                onMove(t.id, p.x, p.y, true)
              }}
            />
          ))}
        </Layer>

        {drag && (
          <Layer listening={false}>
            <Line
              points={[drag.fromX, drag.fromY, drag.x, drag.y]}
              stroke="#f3c35a"
              strokeWidth={3 / view.scale}
              dash={[10 / view.scale, 6 / view.scale]}
            />
            <Circle x={drag.fromX} y={drag.fromY} radius={5 / view.scale} fill="#f3c35a" />
            <Group x={drag.x + 18 / view.scale} y={drag.y - 34 / view.scale} scaleX={1 / view.scale} scaleY={1 / view.scale}>
              <Rect width={70} height={26} cornerRadius={6} fill="#000000cc" />
              <Text
                width={70}
                height={26}
                align="center"
                verticalAlign="middle"
                text={`${distanceFeet(g, drag.fromX, drag.fromY, drag.x, drag.y)} ft`}
                fill="#f3c35a"
                fontStyle="bold"
                fontSize={14}
              />
            </Group>
          </Layer>
        )}
      </Stage>

      <div className="map-tools">
        <button title="Aproximar" onClick={() => zoomAt(1.25, size.w / 2, size.h / 2)}>
          +
        </button>
        <button title="Afastar" onClick={() => zoomAt(0.8, size.w / 2, size.h / 2)}>
          −
        </button>
        <button title="Ver o mapa todo" onClick={fit}>
          ⤢
        </button>
      </div>
      <div className="map-hint">Arraste o fundo para mover · roda do mouse para zoom · segure Alt para soltar fora da grade</div>
    </div>
  )
}

interface TokenNodeProps {
  token: Token
  grid: number
  selected: boolean
  draggable: boolean
  showHp: boolean
  onSelect: () => void
  onDragStart: (x: number, y: number) => void
  onDragMove: (x: number, y: number) => void
  onDragEnd: (x: number, y: number, free: boolean) => void
}

function TokenNode({ token: t, grid, selected, draggable, showHp, onSelect, onDragStart, onDragMove, onDragEnd }: TokenNodeProps) {
  const [img] = useImage(t.image_url ?? '', 'anonymous')
  const r = (t.size * grid) / 2 - Math.max(1.5, grid * 0.04)
  const ring = Math.max(2, grid * 0.05)
  const hpPct = t.hp_max && t.hp_max > 0 && t.hp != null ? Math.max(0, Math.min(1, t.hp / t.hp_max)) : null

  return (
    <Group
      x={t.x}
      y={t.y}
      draggable={draggable}
      opacity={t.hidden ? 0.45 : 1}
      onMouseDown={(e) => {
        e.cancelBubble = true
        onSelect()
      }}
      onTouchStart={(e) => {
        e.cancelBubble = true
        onSelect()
      }}
      onDragStart={(e) => {
        e.cancelBubble = true
        onSelect()
        onDragStart(e.target.x(), e.target.y())
      }}
      onDragMove={(e) => {
        e.cancelBubble = true
        onDragMove(e.target.x(), e.target.y())
      }}
      onDragEnd={(e) => {
        e.cancelBubble = true
        const free = (e.evt as MouseEvent).altKey === true
        onDragEnd(e.target.x(), e.target.y(), free)
      }}
      onMouseEnter={(e) => {
        if (draggable) e.target.getStage()!.container().style.cursor = 'grab'
      }}
      onMouseLeave={(e) => {
        e.target.getStage()!.container().style.cursor = ''
      }}
    >
      {selected && <Circle radius={r + ring * 2.2} stroke="#f3c35a" strokeWidth={ring} shadowColor="#f3c35a" shadowBlur={12} />}
      <Circle radius={r} fill={t.color} shadowColor="#000" shadowBlur={8} shadowOpacity={0.6} />
      {img ? (
        <Group clipFunc={(ctx) => ctx.arc(0, 0, r - ring, 0, Math.PI * 2, false)}>
          <KImage image={img} x={-(r - ring)} y={-(r - ring)} width={(r - ring) * 2} height={(r - ring) * 2} />
        </Group>
      ) : (
        <Text
          text={initials(t.name)}
          width={r * 2}
          height={r * 2}
          x={-r}
          y={-r}
          align="center"
          verticalAlign="middle"
          fontSize={Math.max(10, r * 0.7)}
          fontStyle="bold"
          fill="#120f16"
          listening={false}
        />
      )}
      <Circle radius={r} stroke={t.color} strokeWidth={ring} listening={false} />
      {showHp && hpPct != null && (
        <Group y={r + ring + 2} listening={false}>
          <Rect x={-r} width={r * 2} height={Math.max(4, grid * 0.08)} fill="#000000aa" cornerRadius={2} />
          <Rect
            x={-r}
            width={r * 2 * hpPct}
            height={Math.max(4, grid * 0.08)}
            fill={hpPct > 0.5 ? '#5fbf6a' : hpPct > 0.25 ? '#e0a526' : '#e05656'}
            cornerRadius={2}
          />
        </Group>
      )}
      {t.name && (
        <Group y={r + ring + (showHp && hpPct != null ? grid * 0.12 + 4 : 2)} listening={false}>
          <Text
            text={t.name}
            fontSize={Math.max(11, grid * 0.2)}
            fill="#fff"
            align="center"
            width={Math.max(r * 4, 120)}
            x={-Math.max(r * 4, 120) / 2}
            shadowColor="#000"
            shadowBlur={4}
            shadowOpacity={1}
          />
        </Group>
      )}
      {t.hidden && <Text text="👁‍🗨" fontSize={Math.max(12, r * 0.5)} x={r * 0.4} y={-r} listening={false} />}
    </Group>
  )
}
