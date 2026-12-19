'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Pause, Play, Trash2, X } from 'lucide-react'
import { CODE, HUB } from '../lib/conversation'
import { remember, restore } from '../lib/history'

export const panels = {
  about: 'About Helen',
  privacy: 'Privacy',
  preview: 'Research preview',
  history: 'Call history',
}
export type Panel = keyof typeof panels

function Sample() {
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  return (
    <>
      <audio
        ref={audio}
        preload="none"
        src="/helen.wav"
        onPause={() => setPlaying(false)}
        onPlaying={() => setPlaying(true)}
      />
      <button
        className="pill"
        onClick={() =>
          playing ? audio.current?.pause() : audio.current?.play().catch(() => setFailed(true))
        }
      >
        {playing ? <Pause /> : <Play />}
        {playing ? 'Pause' : 'Hear Helen'}
      </button>
      {failed && <p>Couldn’t play the sample. Please try again.</p>}
    </>
  )
}

function History() {
  const [history, setHistory] = useState(restore)
  const [confirm, setConfirm] = useState(false)
  const [failed, setFailed] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [])
  if (!history.length) return <p>Your conversations with Helen will appear here on this device.</p>
  return (
    <>
      <div className="records">
        {history.map(({ role, content }, i) => (
          <p key={i}>
            <strong>{role === 'user' ? 'You' : 'Helen'}</strong>
            {content}
          </p>
        ))}
        <div ref={end} />
      </div>
      {failed && <p>Couldn’t clear history. Try clearing site data in your browser.</p>}
      {confirm ? (
        <div className="choices">
          <button onClick={() => setConfirm(false)}>Keep</button>
          <button className="pill danger" onClick={() => (remember([]) ? setHistory([]) : setFailed(true))}>
            Delete from this device
          </button>
        </div>
      ) : (
        <button className="clear" onClick={() => setConfirm(true)}>
          <Trash2 />
          Forget conversation
        </button>
      )}
    </>
  )
}

export function PanelDialog({ name, close }: { name: Panel; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const entry = dialog.current!
    entry.showModal()
    return () => entry.close()
  }, [])
  return (
    <dialog
      aria-labelledby="modal-title"
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article>
        <div className="dialog-head">
          <h2 id="modal-title">{panels[name]}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {name === 'history' && <History />}
        {name === 'about' && (
          <>
            <p>
              Helen is an AI voice assistant who speaks Cameroon Pidgin English. Try asking her, “Weti you di
              do today?”
            </p>
            <Sample />
            <p>
              Turaco builds speech and language tools for African languages. Helen listens with Turaco ASR
              Small V3 and speaks with Fako. Groq generates her replies.
            </p>
            <p>
              Calls last two minutes. Your first call downloads about 460 MB. Your browser can reuse these
              files next time.
            </p>
            <div className="resources">
              <a href={HUB + '/turaco-fako-tts-wes'}>
                Fako voice <ArrowUpRight />
              </a>
              <a href={HUB + '/turaco-asr-wes-small-v3'}>
                ASR Small V3 <ArrowUpRight />
              </a>
              <a href={CODE}>
                GitHub <ArrowUpRight />
              </a>
              <a href="https://github.com/joshkim456/visi">
                Visi <ArrowUpRight />
              </a>
            </div>
          </>
        )}
        {name === 'privacy' && (
          <>
            <p>
              Your microphone audio stays on this device. The speech models run in your browser. The app does
              not save recordings.
            </p>
            <p>
              What you say is turned into text. Your words and a short piece of your recent conversation go
              through our Vercel function to <a href="https://console.groq.com/docs/your-data">Groq</a> for a
              reply. This browser remembers topics from your last call for the next greeting. Avoid sharing
              sensitive information.
            </p>
            <p>
              Helen remembers up to 60 messages in this browser, including after you close it. Anyone using
              this profile can read them. Choose “Forget conversation” in Call history to clear them.
            </p>
          </>
        )}
        {name === 'preview' && (
          <>
            <p>
              Helen is an experimental AI. She can mishear you and give incorrect answers. Double-check
              anything important.
            </p>
            <p>
              Speak naturally and pause for a reply. You can interrupt Helen. Tap the captions icon if she
              mishears you.
            </p>
            <p>Calls end after two minutes so more people can try Helen. You can call back anytime.</p>
          </>
        )}
      </article>
    </dialog>
  )
}
