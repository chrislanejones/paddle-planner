import { WifiSlash } from './icons.js'

// A header pill that appears only without a network. Saved forecasts carry their own age where they are shown.
export default function OfflineStatus({ online }) {
  if (online) return null
  return (
    <span className="offline-pill" role="status">
      <WifiSlash size={18} aria-hidden="true" />Offline
    </span>
  )
}
