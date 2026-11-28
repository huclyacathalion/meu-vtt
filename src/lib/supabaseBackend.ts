import { createClient, type SupabaseClient } from '@supabase/supabase-js'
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
      const filter = `room_id=eq.${roomId}`
      const channel = sb
        .channel(`room:${roomId}`, { config: { broadcast: { self: false } } })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (p) =>
          onEvent({ type: 'room', room: p.new as Room }),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter }, (p) => {
          if (p.eventType !== 'DELETE') onEvent({ type: 'member', member: p.new as Member })
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tokens', filter }, (p) =>
          onEvent({ type: 'token', token: p.new as Token }),
        )
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tokens', filter }, (p) =>
          onEvent({ type: 'token', token: p.new as Token }),
        )
        // DELETE events can't be filtered by column; they only carry the id.
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'tokens' }, (p) => {
          const id = (p.old as { id?: string }).id
          if (id) onEvent({ type: 'tokenDelete', id })
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) =>
          onEvent({ type: 'message', message: p.new as Message }),
        )
        .on('broadcast', { event: 'move' }, ({ payload }) =>
          onEvent({ type: 'tokenMove', id: payload.id, x: payload.x, y: payload.y }),
        )
        // Sent by the GM when a token is hidden or deleted, because players stop
        // receiving database events for rows they are no longer allowed to read.
        .on('broadcast', { event: 'gone' }, ({ payload }) => onEvent({ type: 'tokenDelete', id: payload.id }))
        .subscribe()

      const send = (event: string, payload: object) => channel.send({ type: 'broadcast', event, payload })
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
          sb.removeChannel(channel)
        },
      }
    },
  }
}
