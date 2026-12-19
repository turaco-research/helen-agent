// Per warm function instance. Groq still enforces the organization-wide limits.
export class Quota {
  private calls: number[] = []
  private blockedUntil = 0

  pause(seconds: number) {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + seconds * 1000)
  }

  reserve(now = Date.now()) {
    this.calls = this.calls.filter((t) => t > now - 86_400_000)
    const minute = this.calls.filter((t) => t > now - 60_000)
    const next = Math.max(
      this.blockedUntil,
      minute.length >= 10 ? minute[0] + 60_000 : 0,
      this.calls.length >= 95 ? this.calls[0] + 86_400_000 : 0,
    )
    if (next > now) return Math.ceil((next - now) / 1000)
    this.calls.push(now)
    return 0
  }
}

// Keep one visitor from consuming both model pools in rapid succession.
// Vercel supplies the real client IP. Retain only a minute of timestamps in memory.
export class VisitorLimit {
  private visits = new Map<string, number[]>()

  reserve(visitor: string, now = Date.now()) {
    for (const [id, times] of this.visits) {
      if (times.at(-1)! <= now - 60000) this.visits.delete(id)
    }
    const recent = (this.visits.get(visitor) ?? []).filter((t) => t > now - 60000)
    if (recent.length >= 6) return Math.ceil((recent[0] + 60000 - now) / 1000)
    if (this.visits.size < 512 || recent.length) this.visits.set(visitor, [...recent, now])
    return 0
  }
}
