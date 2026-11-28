export type Role = 'gm' | 'player'

export interface Room {
  id: string
  code: string
  name: string
  gm_id: string
  map_url: string | null
  grid_size: number // pixels per cell on the map image
  grid_offset_x: number
  grid_offset_y: number
  grid_visible: boolean
  created_at: string
}

export interface Member {
  room_id: string
  user_id: string
  name: string
  role: Role
  color: string
}

export interface Token {
  id: string
  room_id: string
  name: string
  x: number // map coordinates (pixels), centre of token
  y: number
  size: number // in grid cells (1 = medium, 2 = large...)
  color: string
  image_url: string | null
  owner_id: string | null
  hidden: boolean
  hp: number | null
  hp_max: number | null
  updated_at?: string
}

export interface RollDie {
  sides: number
  value: number
  dropped: boolean
}

export interface RollTerm {
  kind: 'dice' | 'const'
  sign: 1 | -1
  text: string
  dice?: RollDie[]
  value: number
}

export interface RollResult {
  expression: string
  terms: RollTerm[]
  total: number
  /** natural 20 / natural 1 on a single kept d20 */
  crit: 'success' | 'fail' | null
}

export interface Message {
  id: string
  room_id: string
  user_id: string
  author: string
  kind: 'chat' | 'roll' | 'system'
  text: string
  roll: RollResult | null
  whisper_gm: boolean
  created_at: string
}

export interface RoomSnapshot {
  room: Room
  members: Member[]
  tokens: Token[]
  messages: Message[]
}

export type RoomEvent =
  | { type: 'room'; room: Room }
  | { type: 'member'; member: Member }
  | { type: 'token'; token: Token }
  | { type: 'tokenDelete'; id: string }
  | { type: 'tokenMove'; id: string; x: number; y: number }
  | { type: 'message'; message: Message }

export type RoomPatch = Partial<
  Pick<Room, 'name' | 'map_url' | 'grid_size' | 'grid_offset_x' | 'grid_offset_y' | 'grid_visible'>
>

export interface RoomConnection {
  load(): Promise<RoomSnapshot>
  updateRoom(patch: RoomPatch): Promise<void>
  createToken(token: Token): Promise<void>
  updateToken(token: Token): Promise<void>
  deleteToken(id: string): Promise<void>
  /** Ephemeral position while dragging — not persisted. */
  moveTokenLive(id: string, x: number, y: number): void
  sendMessage(m: Omit<Message, 'id' | 'created_at' | 'room_id' | 'user_id'>): Promise<void>
  uploadImage(file: File, maxSize: number): Promise<string>
  close(): void
}

export interface Backend {
  mode: 'local' | 'supabase'
  userId(): Promise<string>
  createRoom(roomName: string, playerName: string): Promise<Room>
  joinRoom(code: string, playerName: string): Promise<Room>
  /** Returns the room if the current user is already a member, else null. */
  findMyRoom(code: string): Promise<Room | null>
  connect(roomId: string, onEvent: (e: RoomEvent) => void): RoomConnection
}
