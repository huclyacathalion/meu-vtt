import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import { nanoid } from 'nanoid'
import { resizeImage } from './image'
import type { Backend, Member, Message, Room, RoomConnection, RoomEvent, Token } from './types'

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message)
}

export function createSupabaseBackend(url: string, anonKey: string): Backend {
  const sb: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })

  let userPromise: Promise<string> | null = null
  const userId = () =>
    (userPromise ??= (async () => {
      const { data } = await sb.auth.getSession()
      if (data.session) return data.session.user.id
      const res = await sb.auth.signInAnonymously()
      if (res.error)
        throw new Error(
          `Não consegui entrar anonimamente no Supabase (${res.error.message}). ` +
            'Ative "Anonymous sign-ins" em Authentication → Sign In / Providers.',
        )
      return res.data.user!.id
    })().catch((e) => {
      userPromise = null
      throw e
    }))

  /**
   * One realtime channel per room, shared by every connection to it. React's StrictMode
   * (and fast remounts) would otherwise close a channel while a new one with the same
   * topic is joining, leaving the new one dead.
   */
  interface SharedChannel {
    listeners: Set<(e: RoomEvent) => void>
    ready: Promise<RealtimeChannel>
    closeTimer: ReturnType<typeof setTimeout> | null
  }
  const channels = new Map<string, SharedChannel>()

  function acquireChannel(roomId: string): SharedChannel {
    const existing = channels.get(roomId)
    if (existing) {
      if (existing.closeTimer) clearTimeout(existing.closeTimer)
      existing.closeTimer = null
      return existing
    }
    const listeners = new Set<(e: RoomEvent) => void>()
    const emit = (e: RoomEvent) => listeners.forEach((l) => l(e))
    const filter = `room_id=eq.${roomId}`
    // Subscribe only after the session is restored, so the channel joins as the signed-in
    // user; otherwise the database rules would hide every change from it.
    const ready = userId().then(async () => {
      const { data } = await sb.auth.getSession()
      if (data.session) await sb.realtime.setAuth(data.session.access_token)
      return sb
        .channel(`room:${roomId}`, { config: { broadcast: { self: false } } })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (p) =>
          emit({ type: 'room', room: p.new as Room }),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter }, (p) => {
          if (p.eventType !== 'DELETE') emit({ type: 'member', member: p.new as Member })
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tokens', filter }, (p) =>
          emit({ type: 'token', token: p.new as Token }),
        )
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tokens', filter }, (p) =>
          emit({ type: 'token', token: p.new as Token }),
        )
        // DELETE events can't be filtered by column; they only carry the id.
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'tokens' }, (p) => {
          const id = (p.old as { id?: string }).id
          if (id) emit({ type: 'tokenDelete', id })
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) =>
          emit({ type: 'message', message: p.new as Message }),
        )
        .on('broadcast', { event: 'move' }, ({ payload }) =>
          emit({ type: 'tokenMove', id: payload.id, x: payload.x, y: payload.y }),
        )
        // Sent by the GM when a token is hidden or deleted, because players stop
        // receiving database events for rows they are no longer allowed to read.
        .on('broadcast', { event: 'gone' }, ({ payload }) => emit({ type: 'tokenDelete', id: payload.id }))
        .subscribe()
    })
    const shared: SharedChannel = { listeners, ready, closeTimer: null }
    channels.set(roomId, shared)
    return shared
  }

  function releaseChannel(roomId: string, listener: (e: RoomEvent) => void) {
    const shared = channels.get(roomId)
    if (!shared) return
    shared.listeners.delete(listener)
    if (shared.listeners.size > 0 || shared.closeTimer) return
    shared.closeTimer = setTimeout(() => {
      if (shared.listeners.size > 0) return
      channels.delete(roomId)
      shared.ready.then((ch) => sb.removeChannel(ch))
    }, 2000)
  }

  return {
    mode: 'supabase',
    userId,
    async createRoom(roomName, playerName) {
      await userId()
      const { data, error } = await sb.rpc('create_room', { p_name: roomName, p_player_name: playerName })
      fail(error)
      return data as Room
    },
    async joinRoom(code, playerName) {
      await userId()
      const { data, error } = await sb.rpc('join_room', { p_code: code, p_player_name: playerName })
      fail(error)
      return data as Room
    },
    async findMyRoom(code) {
      await userId()
      const { data, error } = await sb.rpc('find_my_room', { p_code: code })
      fail(error)
      return ((data as Room[]) ?? [])[0] ?? null
    },
    connect(roomId, onEvent): RoomConnection {
      const shared = acquireChannel(roomId)
      shared.listeners.add(onEvent)
      const send = (event: string, payload: object) =>
        shared.ready.then((ch) => ch.send({ type: 'broadcast', event, payload }))
      const local = (e: RoomEvent) => onEvent(e)

      return {
        async load() {
          await userId()
          const [room, members, tokens, messages] = await Promise.all([
            sb.from('rooms').select('*').eq('id', roomId).single(),
            sb.from('members').select('*').eq('room_id', roomId),
            sb.from('tokens').select('*').eq('room_id', roomId),
            sb.from('messages').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(200),
          ])
          fail(room.error)
          fail(members.error)
          fail(tokens.error)
          fail(messages.error)
          return {
            room: room.data as Room,
            members: members.data as Member[],
            tokens: tokens.data as Token[],
            messages: (messages.data as Message[]).reverse(),
          }
        },
        async updateRoom(patch) {
          const { data, error } = await sb.from('rooms').update(patch).eq('id', roomId).select().single()
          fail(error)
          local({ type: 'room', room: data as Room })
        },
        async createToken(token) {
          const row = { ...token }
          delete row.updated_at
          local({ type: 'token', token })
          const { error } = await sb.from('tokens').insert(row)
          fail(error)
        },
        async updateToken(token) {
          const row: Partial<Token> = { ...token }
          delete row.updated_at
          delete row.id
          delete row.room_id
          local({ type: 'token', token })
          const { error } = await sb.from('tokens').update(row).eq('id', token.id)
          fail(error)
          if (token.hidden) send('gone', { id: token.id })
        },
        async deleteToken(id) {
          local({ type: 'tokenDelete', id })
          const { error } = await sb.from('tokens').delete().eq('id', id)
          fail(error)
          send('gone', { id })
        },
        moveTokenLive(id, x, y) {
          send('move', { id, x, y })
        },
        async sendMessage(m) {
          const uid = await userId()
          const { data, error } = await sb
            .from('messages')
            .insert({ ...m, room_id: roomId, user_id: uid })
            .select()
            .single()
          fail(error)
          local({ type: 'message', message: data as Message })
        },
        async uploadImage(file, maxSize) {
          const blob = await resizeImage(file, maxSize)
          const path = `${roomId}/${nanoid()}.webp`
          const { error } = await sb.storage.from('images').upload(path, blob, { contentType: 'image/webp' })
          fail(error)
          return sb.storage.from('images').getPublicUrl(path).data.publicUrl
        },
        close() {
          releaseChannel(roomId, onEvent)
        },
      }
    },
  }
}
