import type { Member, Message, Room, RoomEvent, RoomSnapshot, Token } from './types'

export interface RoomState {
  room: Room
  members: Record<string, Member>
  tokens: Record<string, Token>
  messages: Message[]
}

export type Action = { type: 'init'; snapshot: RoomSnapshot } | RoomEvent

export function fromSnapshot(s: RoomSnapshot): RoomState {
  return {
    room: s.room,
    members: Object.fromEntries(s.members.map((m) => [m.user_id, m])),
    tokens: Object.fromEntries(s.tokens.map((t) => [t.id, t])),
    messages: s.messages,
  }
}

export function reducer(state: RoomState | null, action: Action): RoomState | null {
  if (action.type === 'init') return fromSnapshot(action.snapshot)
  if (!state) return state
  switch (action.type) {
    case 'room':
      return { ...state, room: action.room }
    case 'member':
      return { ...state, members: { ...state.members, [action.member.user_id]: action.member } }
    case 'token':
      return { ...state, tokens: { ...state.tokens, [action.token.id]: action.token } }
    case 'tokenMove': {
      const t = state.tokens[action.id]
      if (!t) return state
      return { ...state, tokens: { ...state.tokens, [t.id]: { ...t, x: action.x, y: action.y } } }
    }
    case 'tokenDelete': {
      if (!state.tokens[action.id]) return state
      const tokens = { ...state.tokens }
      delete tokens[action.id]
      return { ...state, tokens }
    }
    case 'message':
      if (state.messages.some((m) => m.id === action.message.id)) return state
      return { ...state, messages: [...state.messages, action.message].slice(-300) }
  }
}
