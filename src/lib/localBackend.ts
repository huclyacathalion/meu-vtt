/**
 * Local "demo" backend: stores everything in this browser's localStorage and syncs
 * between tabs with BroadcastChannel. Each tab is a different user, so you can open
 * one tab as the GM and others as players to try the table without any server.
 */
import { nanoid } from 'nanoid'
import { blobToDataUrl, resizeImage } from './image'
import type { Backend, Member, Message, Room, RoomConnection, RoomEvent, Token } from './types'
import { makeRoomCode, playerColor } from './util'

interface Db {
  rooms: Record<string, Room>
  members: Member[]
  tokens: Record<string, Token>
  messages: Message[]
}

const DB_KEY = 'vtt-local-db'
const CHANNEL = 'vtt-local'

function readDb(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return { rooms: {}, members: [], tokens: {}, messages: [] }
}

function writeDb(db: Db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch (e) {
    console.error(e)
    throw new Error('O armazenamento local do navegador está cheio. Use imagens menores ou configure o Supabase.')
  }
}

function mutate(fn: (db: Db) => void) {
  const db = readDb()
  fn(db)
  writeDb(db)
}

function myId(): string {
  let id = sessionStorage.getItem('vtt-local-uid')
  if (!id) {
    id = nanoid()
    sessionStorage.setItem('vtt-local-uid', id)
  }
  return id
}

type Wire = { roomId: string; event: RoomEvent }

export function createLocalBackend(): Backend {
  const channel = new BroadcastChannel(CHANNEL)

  const addMember = (db: Db, room: Room, name: string, role: Member['role']) => {
    const uid = myId()
    const existing = db.members.find((m) => m.room_id === room.id && m.user_id === uid)
    if (existing) {
      existing.name = name
      return existing
    }
    const member: Member = {
      room_id: room.id,
      user_id: uid,
      name,
      role,
      color: playerColor(db.members.filter((m) => m.room_id === room.id).length),
    }
    db.members.push(member)
    return member
  }

  const emit = (roomId: string, event: RoomEvent) => channel.postMessage({ roomId, event } satisfies Wire)

  return {
    mode: 'local',
    async userId() {
      return myId()
    },
    async createRoom(roomName, playerName) {
      const room: Room = {
        id: nanoid(),
        code: makeRoomCode(),
        name: roomName,
        gm_id: myId(),
        map_url: null,
        grid_size: 70,
        grid_offset_x: 0,
        grid_offset_y: 0,
        grid_visible: true,
        created_at: new Date().toISOString(),
      }
      mutate((db) => {
        db.rooms[room.id] = room
        addMember(db, room, playerName, 'gm')
      })
      return room
    },
    async joinRoom(code, playerName) {
      let found: Room | undefined
      let member: Member | undefined
      mutate((db) => {
        found = Object.values(db.rooms).find((r) => r.code === code.toUpperCase())
        if (found) member = addMember(db, found, playerName, found.gm_id === myId() ? 'gm' : 'player')
      })
      if (!found) throw new Error('Mesa não encontrada. Confira o código.')
      emit(found.id, { type: 'member', member: member! })
      return found
    },
    async findMyRoom(code) {
      const db = readDb()
      const room = Object.values(db.rooms).find((r) => r.code === code.toUpperCase())
      if (!room) return null
      return db.members.some((m) => m.room_id === room.id && m.user_id === myId()) ? room : null
    },
    connect(roomId, onEvent): RoomConnection {
      const listener = (e: MessageEvent<Wire>) => {
        if (e.data.roomId === roomId) onEvent(e.data.event)
      }
      channel.addEventListener('message', listener)
      const both = (event: RoomEvent) => {
        onEvent(event)
        emit(roomId, event)
      }
      return {
        async load() {
          const db = readDb()
          const room = db.rooms[roomId]
          if (!room) throw new Error('Mesa não encontrada')
          return {
            room,
            members: db.members.filter((m) => m.room_id === roomId),
            tokens: Object.values(db.tokens).filter((t) => t.room_id === roomId),
            messages: db.messages.filter((m) => m.room_id === roomId).slice(-200),
          }
        },
        async updateRoom(patch) {
          let room!: Room
          mutate((db) => {
            room = db.rooms[roomId] = { ...db.rooms[roomId], ...patch }
          })
          both({ type: 'room', room })
        },
        async createToken(token) {
          await this.updateToken(token)
        },
        async updateToken(token) {
          const t = { ...token, updated_at: new Date().toISOString() }
          mutate((db) => {
            db.tokens[t.id] = t
          })
          both({ type: 'token', token: t })
        },
        async deleteToken(id) {
          mutate((db) => {
            delete db.tokens[id]
          })
          both({ type: 'tokenDelete', id })
        },
        moveTokenLive(id, x, y) {
          emit(roomId, { type: 'tokenMove', id, x, y })
        },
        async sendMessage(m) {
          const message: Message = {
            ...m,
            id: nanoid(),
            room_id: roomId,
            user_id: myId(),
            created_at: new Date().toISOString(),
          }
          mutate((db) => {
            db.messages.push(message)
            db.messages = db.messages.slice(-500)
          })
          both({ type: 'message', message })
        },
        async uploadImage(file, maxSize) {
          // keep localStorage small: JPEG-ish quality, modest size
          const blob = await resizeImage(file, Math.min(maxSize, 1600), 'image/webp', 0.75)
          return blobToDataUrl(blob)
        },
        close() {
          channel.removeEventListener('message', listener)
        },
      }
    },
  }
}
