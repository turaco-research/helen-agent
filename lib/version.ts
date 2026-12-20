export const version = process.env.NEXT_PUBLIC_HELEN_BUILD

export async function latestVersion(signal: AbortSignal) {
  try {
    const response = await fetch('/runtime/version.json', { cache: 'no-store', signal })
    if (!response.ok) return
    const data = await response.json()
    if (typeof data.version === 'string' && data.version) return data.version as string
  } catch {
    // A failed update check must not keep a caller from using Helen.
  }
}
