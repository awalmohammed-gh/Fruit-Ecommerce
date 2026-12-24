/**
 * Banner: the announcement bar above every store page, set in Admin → Settings → Announcements. Module:
 * components/common. Dismissing it lasts for this browser session and only for that message, so a new message shows.
 * AnnouncementBar is the bar itself, also used by the admin preview with unsaved changes.
 * Rotating: when the admin adds more messages, the bar shows them in turn (the first message, then the others), each
 * for the seconds the admin chose. It holds still while the pointer is over it or the keyboard is inside it, and a
 * Pause button stops it for good (WCAG 2.2.2). A message with a link opens it (ContentLink: a store page, a home page
 * section or another website in a new tab). Closing the bar hides all its messages for the visit.
 * Browser storage: only whether a bar was shown last time ("1" or "0"), never the message, so the page knows whether to
 * hold the bar's space while the content loads.
 */
import { LeafIcon, PauseIcon, PlayIcon, TruckIcon, XIcon, ZapIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useSiteContent } from '../../hooks/useSiteContent'
import ContentLink from './ContentLink'
import type { Announcement } from '../../frontApisRoute/content'

type BarContent = Pick<Announcement, 'message' | 'secondary' | 'link' | 'messages' | 'seconds'>
/** The bar's messages in turn: the first one, then the admin's extra ones (blank ones, as in an unsaved preview, skipped). */
const barMessages = (announcement: BarContent) =>
  [{ text: announcement.message, link: announcement.link ?? '' }, ...(announcement.messages ?? []).filter((item) => item.text.trim())]
/** What closing the bar remembers: all its messages, so a changed message shows again. One message: just that message, as before. */
const closedKey = (announcement: BarContent) => barMessages(announcement).map((item) => item.text).join(' | ')

// Whether this browser saw a bar last time ("1" or "0"; nothing on a first visit). Only that yes or no is kept,
// never the message, so the page knows whether to hold the bar's space while the content loads.
const SHOWN_KEY = 'greenfarm.announcement.shown'
const lastShown = () => { try { return localStorage.getItem(SHOWN_KEY) } catch { return null } }

// The announcement bar above every store page, set in Admin → Settings → Announcements.
// Dismissing it lasts for this browser session, and only for this message: a new message shows again.
const Banner = () => {
    const { pathname } = useLocation()
    const compact = pathname === '/products' || pathname.startsWith('/category/')
    const { data } = useSiteContent()
    const announcement = data?.announcement
    const [dismissed, setDismissed] = useState(() => {
        try { return sessionStorage.getItem('banner_dismissed') ?? '' } catch { return '' }
    })
    const [expected] = useState(() => lastShown() !== '0')
    const shown = !!announcement && dismissed !== closedKey(announcement)
    useEffect(() => {
        if (!data) return
        try { localStorage.setItem(SHOWN_KEY, shown ? '1' : '0') } catch { /* storage unavailable */ }
    }, [data, shown])

    // Until the content arrives, keep the bar's space so the page doesn't jump down when it appears. Not when this
    // browser saw no bar last time (turned off, or dismissed this session): holding space for a bar that then
    // doesn't come moves the whole page up instead.
    if (!data) return expected && !dismissed ? <AnnouncementBar announcement={{ message: 'Fresh groceries delivered across Ghana', secondary: '' }} placeholder /> : null
    if (!announcement || !shown) return null

    const dismissBanner = () => {
        setDismissed(closedKey(announcement))
        try { sessionStorage.setItem('banner_dismissed', closedKey(announcement)) } catch { /* storage unavailable */ }
    }
    return <AnnouncementBar announcement={announcement} onDismiss={dismissBanner} compact={compact} />
}

// The bar itself; the admin preview renders it with unsaved changes.
// placeholder: the empty bar holding its space while the content loads.
export const AnnouncementBar = ({ announcement, onDismiss, placeholder = false, compact = false }: { announcement: BarContent; onDismiss?: () => void; placeholder?: boolean; compact?: boolean }) => {
  const items = barMessages(announcement)
  const [at, setAt] = useState(0)
  // paused: the shopper pressed Pause. holding: the pointer is over the bar or the keyboard is inside it.
  const [paused, setPaused] = useState(false)
  const [holding, setHolding] = useState(false)
  const rotating = !placeholder && items.length > 1
  const seconds = Math.min(15, Math.max(3, announcement.seconds ?? 5))
  useEffect(() => {
    if (!rotating || paused || holding) return
    const timer = window.setInterval(() => setAt((index) => index + 1), seconds * 1000)
    return () => window.clearInterval(timer)
  }, [rotating, paused, holding, seconds])
  // The list can get shorter (the admin preview while editing), so the turn wraps around.
  const turn = at % items.length
  const current = items[turn]!
  const words = turn === 0 && !compact && /^Fresh groceries delivered across (Accra|Ghana)$/.test(current.text)
    ? 'Farm-fresh groceries delivered to your doorstep, across Ghana.' : current.text || ' '
  // Phones and tablets: a shorter wording of that message; on phones any message may take two lines instead of cut off with "…".
  const message = <span key={turn} className={`font-medium max-sm:line-clamp-2 max-sm:text-balance sm:truncate ${rotating ? 'motion-safe:animate-fade-in' : ''}`}>
    {words === current.text ? words : <><span className="lg:hidden">Fresh groceries delivered across Ghana</span><span className="max-lg:hidden">{words}</span></>}
  </span>
  return (
        <div aria-hidden={placeholder || undefined} className="store-announcement bg-linear-to-r from-app-green via-emerald-800 to-app-green text-white text-ui-caption relative overflow-hidden"
          {...(rotating && { role: 'region', 'aria-label': 'Announcements', onMouseEnter: () => setHolding(true), onMouseLeave: () => setHolding(false),
            onFocus: () => setHolding(true), onBlur: () => setHolding(false) })}>
          <div className={`flex-center max-w-7xl mx-auto pl-4 ${rotating ? 'pr-16 sm:px-16' : 'pr-9 sm:px-10'} lg:px-8 py-2 gap-6`}>
            <div className="flex-center gap-2 min-w-0">
              {compact ? <TruckIcon className="size-4 shrink-0" aria-hidden="true" /> : <LeafIcon className="size-4 shrink-0" aria-hidden="true" />}
              {/* A non-breaking space keeps the line height while the message loads. A message with a link opens it. */}
              {current.link && !placeholder
                ? <ContentLink to={current.link} className="min-w-0 flex underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-white rounded-sm">{message}</ContentLink>
                : message}
            </div>
            {announcement.secondary && <>
            <span className='hidden sm:inline text-white/40' aria-hidden="true">| </span>
            <div className='hidden sm:flex items-center gap-2 min-w-0'>
                <ZapIcon className='size-3.5 fill-yellow-400 text-yellow shrink-0' aria-hidden="true"/>
                <span className="truncate">{announcement.secondary}</span>
            </div>
            </>}
          </div>
          {rotating && <button type="button" aria-label={paused ? 'Play announcements' : 'Pause announcements'} aria-pressed={paused}
            className="absolute right-9 top-1/2 -translate-y-1/2 hover:bg-white/10 rounded-full transition-colors p-1.5"
            onClick={() => setPaused((now) => !now)}>
            {paused ? <PlayIcon className="size-3.5" aria-hidden="true" /> : <PauseIcon className="size-3.5" aria-hidden="true" />}
          </button>}
          {!placeholder && <button
            aria-label="Dismiss announcement"
            className="absolute right-2 top-1/2 -translate-y-1/2 hover:bg-white/10 rounded-full transition-colors p-1.5"
            onClick={onDismiss}
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </button>}
        </div>
  );
}

export default Banner
