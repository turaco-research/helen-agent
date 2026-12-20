'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { latestVersion, version } from '../lib/version'

export default function UpdateNotice({ idle }: { idle: boolean }) {
  const [available, setAvailable] = useState<string>()
  const [dismissed, setDismissed] = useState<string>()
  useEffect(() => {
    if (!idle || !version) return
    let request: AbortController | undefined
    async function check() {
      if (request || document.hidden) return
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 8000)
      const next = await latestVersion(controller.signal)
      clearTimeout(timeout)
      if (next && !controller.signal.aborted) setAvailable(next)
      request = undefined
    }
    void check()
    const timer = window.setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    window.addEventListener('online', check)
    return () => {
      request?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
      window.removeEventListener('online', check)
    }
  }, [idle])
  if (!idle || !available || available === version || available === dismissed) return null
  return (
    <div className="update-notice" role="status">
      <span>A new version is available</span>
      <button onClick={() => window.location.reload()}>Update</button>
      <button aria-label="Dismiss update" onClick={() => setDismissed(available)}>
        <X aria-hidden />
      </button>
    </div>
  )
}
