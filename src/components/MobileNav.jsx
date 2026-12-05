import { CalendarBlank, List, MapTrifold, Waves } from './icons.js'

const TAB_ITEMS = [
  { id: 'plan', label: 'Plan', Icon: CalendarBlank },
  { id: 'map', label: 'Map', Icon: MapTrifold },
  { id: 'tides', label: 'Tides', Icon: Waves },
  { id: 'more', label: 'More', Icon: List },
]

// Bottom navigation for phones. The current tab shows a filled icon, bold label and a top bar, not color alone.
export default function MobileNav({ tab, onChange }) {
  return (
    <nav className="m-nav" aria-label="Planner sections">
      {TAB_ITEMS.map(({ id, label, Icon }) => (
        <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onChange(id)}>
          <Icon size={24} weight={tab === id ? 'fill' : 'regular'} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
