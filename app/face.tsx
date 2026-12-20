'use client'
import { useState, useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { Visi, createVisi } from 'visi-react'
import type { Call, View } from '../lib/call'
import { SpeechMotion } from '../lib/speech-motion'

export default function Face({
  view,
  call,
  preview = false,
}: {
  view: View
  call: RefObject<Call | null>
  preview?: boolean
}) {
  const [visi] = useState(() =>
    createVisi({
      figure: 'sprout',
      restingMood: 'warm',
      spikiness: 0.06,
      followPointer: true,
      ballWhileWorking: false,
    }),
  )
  const fallback = useRef<HTMLDivElement>(null)
  const [supported, setSupported] = useState<boolean>()
  useEffect(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    setSupported(Boolean(gl))
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }, [])

  const phase = preview ? 'idle' : view.phase
  const speaking = phase === 'speaking'
  const mood = speaking
    ? view.mood
    : phase === 'thinking'
      ? 'curious'
      : view.muted
        ? 'calm'
        : phase === 'listening' && view.detail
          ? 'unsure'
          : 'warm'
  useEffect(() => {
    visi.feel(mood, { over: 0.38 })
  }, [visi, mood])

  // Read the latest phrase without restarting the rhythm on a new caption,
  // emotion, timer tick or microphone mute.
  const animateSpeech = useEffectEvent((motion: SpeechMotion, now: number) => {
    const beat = motion.sample(now, call.current?.playbackRms ?? 0, view.mood, view.caption.endsWith('?'))
    visi.voice(motion.level)
    if (beat) visi.accent(beat.kind, { size: beat.size })
    fallback.current?.style.setProperty('--volume', String(motion.level))
  })

  const activity = speaking ? 'speaking' : view.muted ? 'idle' : phase
  useEffect(() => {
    if (activity === 'speaking') {
      visi.speak()
      visi.voice(0)
      const motion = new SpeechMotion()
      let frame = 0
      const meter = (now: number) => {
        animateSpeech(motion, now)
        frame = requestAnimationFrame(meter)
      }
      frame = requestAnimationFrame(meter)
      return () => {
        cancelAnimationFrame(frame)
        visi.voice(null)
        fallback.current?.style.removeProperty('--volume')
      }
    }
    if (activity === 'thinking') visi.think()
    else if (activity === 'hearing' || activity === 'listening') {
      visi.listen()
      const hearing = activity === 'hearing'
      let count = 0
      let timer: number
      const acknowledge = () => {
        const nod = hearing && count % 2 === 0
        visi.accent(nod ? 'soft-nod' : count % 3 === 0 ? 'glance' : 'tilt', { size: hearing ? 1.35 : 0.9 })
        count++
        timer = window.setTimeout(acknowledge, (hearing ? 2300 : 4900) + Math.random() * 1400)
      }
      timer = window.setTimeout(acknowledge, hearing ? 280 : 3600)
      return () => clearTimeout(timer)
    } else visi.idle()
  }, [visi, activity])

  return (
    <div className="portrait" aria-hidden="true">
      {supported ? (
        <Visi visi={visi} label="Helen" />
      ) : (
        <div ref={fallback} className="fallback" data-activity={activity}>
          <i />
          <i />
        </div>
      )}
    </div>
  )
}
