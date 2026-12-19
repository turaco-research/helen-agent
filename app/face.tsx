'use client'
import { useState, useEffect, type RefObject } from 'react'
import { Visi, createVisi, type AccentName } from 'visi-react'
import type { Call, View } from '../lib/call'

const gestures: Record<View['mood'], AccentName> = {
  calm: 'soft-nod',
  warm: 'small-beat',
  curious: 'tilt',
  unsure: 'glance',
  delighted: 'body-lift',
  startled: 'take',
  angry: 'hard-nod',
  deflated: 'look-away',
  docile: 'soft-nod',
  disdainful: 'shake',
  neutral: 'small-beat',
}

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
      followPointer: preview,
      ballWhileWorking: false,
    }),
  )
  const [supported, setSupported] = useState<boolean>()
  useEffect(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    setSupported(Boolean(gl))
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }, [])
  useEffect(() => {
    if (view.phase === 'speaking') {
      visi.speak()
      visi.feel(view.mood, { over: 0.4, settleMotion: true })
      visi.accent(gestures[view.mood], { size: 0.6 })
      let frame = 0
      const meter = () => {
        visi.voice(call.current?.level ?? 0)
        frame = requestAnimationFrame(meter)
      }
      meter()
      return () => {
        cancelAnimationFrame(frame)
        visi.voice(null)
      }
    }
    if (view.phase === 'thinking') {
      visi.think()
      visi.feel('curious')
    } else if (view.phase === 'hearing') {
      visi.listen()
      visi.feel('warm')
      visi.accent('soft-nod', { size: 0.75 })
    } else if (view.phase === 'listening' && !view.muted) {
      visi.listen()
      visi.feel(view.detail ? 'unsure' : 'warm')
    } else {
      visi.idle()
      visi.feel(view.muted ? 'calm' : 'warm')
    }
  }, [visi, view.phase, view.muted, view.mood, view.detail, call])

  return (
    <div className="portrait" aria-hidden="true">
      {supported ? (
        <Visi visi={visi} label="Helen" />
      ) : (
        <div className="fallback">
          <i />
          <i />
        </div>
      )}
    </div>
  )
}
