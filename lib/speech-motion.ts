import type { AccentName } from 'visi-react'
import type { Mood } from './conversation.ts'

// Alternate a characteristic gesture with smaller ones so long replies don't
// repeat the same nod. Visi alternates the direction of sideways gestures.
const gestures: Record<Mood, AccentName[]> = {
  calm: ['soft-nod', 'tilt', 'small-beat'],
  warm: ['up-nod', 'lean-in', 'soft-nod', 'eye-lead'],
  curious: ['tilt', 'up-nod', 'lean-in'],
  unsure: ['glance', 'tilt', 'soft-nod'],
  delighted: ['body-lift', 'up-nod', 'tilt'],
  startled: ['take', 'glance', 'up-nod'],
  angry: ['hard-nod', 'shake', 'small-beat'],
  deflated: ['look-away', 'soft-nod', 'tilt'],
  docile: ['soft-nod', 'small-beat', 'glance'],
  disdainful: ['shake', 'look-away', 'tilt'],
  neutral: ['soft-nod', 'eye-lead', 'small-beat'],
}

/** One detector per uninterrupted speaking turn. Times are animation frame milliseconds. */
export class SpeechMotion {
  private peak = 0.06
  private previous = 0
  private armed = true
  private nextBeat = 0
  private index = 0
  private lastMood?: Mood
  level = 0

  sample(now: number, rms: number, mood: Mood, question: boolean) {
    // Normalize to recent loud syllables, without amplifying silence. Visi
    // supplies its own springs, so keep the dips between words intact.
    const dt = Math.max(0, now - this.previous)
    this.previous = now
    this.peak = Math.max(0.035, rms, this.peak * Math.exp(-dt / 1700))
    this.level = Math.sqrt(Math.max(0, rms - 0.004) / this.peak)
    if (this.level < 0.38) this.armed = true
    if (!this.armed || this.level < 0.7) return
    this.armed = false
    if (now < this.nextBeat) return

    if (this.lastMood !== mood) this.index = 0
    this.lastMood = mood
    const choices = question && mood === 'warm' ? gestures.curious : gestures[mood]
    const kind = choices[this.index++ % choices.length]
    this.nextBeat = now + (kind === 'small-beat' ? 850 : 1150)
    return { kind, size: 1.15 + 0.5 * this.level }
  }
}
