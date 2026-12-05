// Hands a plain-text trip summary to the phone's share sheet, or copies it, or saves it as a file: whichever the
// browser allows first. Returns a short message for the page to show ('' if the paddler cancelled the share sheet).
export async function shareText(text, title = 'Paddle plan') {
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title, text })
      return 'Shared.'
    } catch (error) {
      if (error?.name === 'AbortError') return ''
    }
  }
  if (await copyText(text)) return 'Trip summary copied.'
  downloadText(text)
  return 'Trip summary saved as paddle-trip.txt.'
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function downloadText(text, name = 'paddle-trip.txt') {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
