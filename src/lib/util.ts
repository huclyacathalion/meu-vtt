const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I

export function makeRoomCode(len = 6): string {
  const buf = new Uint8Array(len)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

export const PLAYER_COLORS = ['#e0a526', '#4f9de8', '#5fbf6a', '#d65a5a', '#b06ad6', '#e07f3a', '#3fbfb5', '#d46aa6']

export function playerColor(index: number): string {
  return PLAYER_COLORS[index % PLAYER_COLORS.length]
}

export function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: A | null = null
  return (...args: A) => {
    const now = Date.now()
    const wait = ms - (now - last)
    if (wait <= 0) {
      last = now
      fn(...args)
    } else {
      pending = args
      if (!timer)
        timer = setTimeout(() => {
          last = Date.now()
          timer = null
          if (pending) fn(...pending)
          pending = null
        }, wait)
    }
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
