/** Hysteresis, adaptive noise floor and sustained onset reject short clicks. */
export class VoiceActivity {
  active = false
  private noise = 0.003
  private onset = 0
  private silence = 0
  private duration = 0
  get quietMs() {
    return this.silence
  }
  reset() {
    this.active = false
    this.onset = 0
    this.silence = 0
    this.duration = 0
  }
  process(rms: number, milliseconds: number): 'start' | 'end' | undefined {
    const threshold = Math.max(0.01, this.noise * 3)
    const voiced = rms > (this.active ? threshold * 0.65 : threshold)
    if (!this.active && !voiced) this.noise = 0.98 * this.noise + 0.02 * Math.min(rms, 0.02)
    if (!this.active) {
      this.onset = voiced ? this.onset + milliseconds : Math.max(0, this.onset - milliseconds * 1.5)
      if (this.onset >= 105) {
        this.active = true
        this.duration = this.onset
        this.silence = 0
        return 'start'
      }
    } else {
      this.duration += milliseconds
      this.silence = voiced ? 0 : this.silence + milliseconds
      if (this.silence >= 700 || this.duration >= 20000) {
        this.reset()
        return 'end'
      }
    }
  }
}
