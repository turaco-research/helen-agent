import type { Metadata } from 'next'
import './style.css'

export const metadata: Metadata = {
  title: 'Call Helen · Turaco Research',
  description: 'Talk to Helen in Cameroon Pidgin English. A voice research preview by Turaco.',
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
