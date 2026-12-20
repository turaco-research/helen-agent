'use client'

import { useEffect, useRef, useState } from 'react'
import { Captions, Check, History, Mic, MicOff, Pencil, Phone, Square, X } from 'lucide-react'
import { Call, initial, type View } from '../lib/call'
import { CALL_SECONDS, trafficMessage } from '../lib/conversation'
import Face from './face'
import UpdateNotice from './update-notice'
import { PanelDialog, type Panel } from './panels'

function clock(value: number) {
  return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
}

function CaptionsPanel({ view, call }: { view: View; call: Call }) {
  const [draft, setDraft] = useState<string>()
  if (draft !== undefined) {
    return (
      <form
        className="correct"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim()) {
            call.correct(draft)
            setDraft(undefined)
          }
        }}
      >
        <input
          aria-label="Correct what Helen heard"
          autoFocus
          maxLength={450}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={!draft.trim()} aria-label="Use correction">
          <Check />
        </button>
        <button type="button" aria-label="Cancel correction" onClick={() => setDraft(undefined)}>
          <X />
        </button>
      </form>
    )
  }
  return (
    <div className="captions" aria-live="polite">
      {view.heard && (
        <p>
          <strong>You</strong> {view.heard}
          {view.phase !== 'hearing' && (
            <button aria-label="Correct what Helen heard" onClick={() => setDraft(view.heard)}>
              <Pencil />
            </button>
          )}
        </p>
      )}
      {view.caption && (
        <p>
          <strong>Helen</strong> {view.caption}
        </p>
      )}
      {!view.heard && !view.caption && <p>{view.muted ? 'Microphone off' : 'Listening…'}</p>}
    </div>
  )
}

export default function Home() {
  const [view, setView] = useState<View>(initial)
  const [panel, setPanel] = useState<Panel>()
  const [captions, setCaptions] = useState(false)
  const [waiting, setWaiting] = useState(0)
  const call = useRef<Call | null>(null)
  const connecting = view.phase === 'connecting'
  const active = !['idle', 'connecting', 'ended'].includes(view.phase)
  const ended = view.phase === 'ended'
  useEffect(() => {
    const stop = () => call.current?.end()
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  useEffect(() => {
    if (!view.retryAt) return
    const tick = () => setWaiting(Math.max(0, Math.ceil((view.retryAt - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [view.retryAt])

  function start() {
    if (view.retryAt > Date.now()) return
    setCaptions(false)
    setWaiting(0)
    call.current = new Call(setView)
    void call.current.start()
  }
  return (
    <main className={active ? 'live' : 'home'}>
      <header>
        <span className="wordmark">Turaco</span>
        {!active && !connecting && (
          <button className="history" onClick={() => setPanel('history')}>
            <History />
            Call history
          </button>
        )}
        {active && (
          <button
            className="cc"
            aria-label="Captions"
            title="Captions"
            aria-pressed={captions}
            onClick={() => setCaptions(!captions)}
          >
            <Captions />
          </button>
        )}
      </header>
      {active ? (
        <>
          <div className="contact">
            <h1>Helen</h1>
            <time title="Time remaining" aria-label={clock(CALL_SECONDS - view.elapsed) + ' remaining'}>
              {clock(CALL_SECONDS - view.elapsed)}
            </time>
          </div>
          <div className="stage">
            <Face view={view} call={call} />
            <div className="live-text">
              {captions && call.current && <CaptionsPanel view={view} call={call.current} />}
              <span role="status">
                {view.muted ? (
                  'Microphone off'
                ) : view.phase === 'speaking' ? (
                  <button className="interrupt" onClick={() => call.current?.stopSpeaking()}>
                    Tap to interrupt
                  </button>
                ) : (
                  view.detail ||
                  (view.phase === 'thinking' ? 'Thinking…' : view.phase === 'hearing' ? 'Listening…' : '')
                )}
              </span>
            </div>
          </div>
          <div className="controls">
            <div className="bar">
              <button onClick={() => call.current?.mute()}>
                {view.muted ? <MicOff /> : <Mic />}
                {view.muted ? 'Unmute' : 'Mute'}
              </button>
              <button onClick={() => call.current?.end()}>
                <Square fill="currentColor" />
                End call
              </button>
            </div>
            <small>Helen can make mistakes. Check important information.</small>
          </div>
        </>
      ) : (
        <>
          <section className="landing" aria-label="Call Helen">
            <div className="tile">
              {ended ? (
                <div className="message" role="status">
                  <h1>{view.title}</h1>
                  {view.detail && (
                    <p>
                      {view.detail}
                      {view.retryAt > 0 && (
                        <small>Call capacity is limited during this research preview.</small>
                      )}
                    </p>
                  )}
                  {view.updateRequired ? (
                    <button className="pill" onClick={() => window.location.reload()}>
                      Update
                    </button>
                  ) : (
                    <button disabled={waiting > 0} onClick={start} className="pill">
                      <Phone fill="currentColor" />
                      {waiting > 0
                        ? waiting <= 120
                          ? 'Try in ' + clock(waiting)
                          : 'Try again later'
                        : 'Call again'}
                    </button>
                  )}
                  <button
                    className="back"
                    onClick={() => {
                      setView({ ...initial, retryAt: view.retryAt })
                    }}
                  >
                    Back
                  </button>
                </div>
              ) : connecting ? (
                <div className="message connecting" role="status">
                  <h1>
                    Connecting to Helen<span className="dots">…</span>
                  </h1>
                  {view.progress > 0 && (
                    <progress aria-label="Preparing voice" max={100} value={view.progress} />
                  )}
                  <p>
                    {view.detail}
                    {view.progress > 0 && ' ' + view.progress + '%'}
                  </p>
                  <button className="back" onClick={() => call.current?.end()}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="call"
                  aria-label="Call Helen"
                  onClick={() =>
                    waiting
                      ? setView({
                          ...view,
                          phase: 'ended',
                          title: 'Helen is busy',
                          detail: trafficMessage,
                        })
                      : start()
                  }
                >
                  <Face view={view} call={call} preview />
                  <span className="action">
                    <Phone fill="currentColor" aria-hidden />
                    Call Helen
                  </span>
                  <span className="language">
                    Cameroon Pidgin English <span>·</span> 2 min
                  </span>
                </button>
              )}
            </div>
            <div className="note">
              <button onClick={() => setPanel('preview')}>Research preview</button>
              <span>·</span>
              <button onClick={() => setPanel('privacy')}>Privacy</button>
            </div>
          </section>
          <footer>
            <button onClick={() => setPanel('about')}>About Helen</button>
          </footer>
        </>
      )}
      <UpdateNotice idle={!active && !connecting && !view.updateRequired} />
      {panel && <PanelDialog name={panel} close={() => setPanel(undefined)} />}
    </main>
  )
}
