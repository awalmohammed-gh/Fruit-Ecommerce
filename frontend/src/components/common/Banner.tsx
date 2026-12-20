/**
 * Banner: the announcement bar above every store page, set in Admin → Settings → Advertisements. Module:
 * components/common. Dismissing it lasts for this browser session and only for that message, so a new message shows.
 * AnnouncementBar is the bar itself, also used by the admin preview with unsaved changes.
 * Browser storage: only whether a bar was shown last time ("1" or "0"), never the message, so the page knows whether to
 * hold the bar's space while the content loads.
 */
import { LeafIcon, TruckIcon, XIcon, ZapIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useSiteContent } from '../../hooks/useSiteContent'
import type { Announcement } from '../../frontApisRoute/content'

// Whether this browser saw a bar last time ("1" or "0"; nothing on a first visit). Only that yes or no is kept,
// never the message, so the page knows whether to hold the bar's space while the content loads.
const SHOWN_KEY = 'greenfarm.announcement.shown'
const lastShown = () => { try { return localStorage.getItem(SHOWN_KEY) } catch { return null } }

// The announcement bar above every store page, set in Admin → Settings → Advertisements.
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
    const shown = !!announcement && dismissed !== announcement.message
    useEffect(() => {
        if (!data) return
        try { localStorage.setItem(SHOWN_KEY, shown ? '1' : '0') } catch { /* storage unavailable */ }
    }, [data, shown])

    // Until the content arrives, keep the bar's space so the page doesn't jump down when it appears. Not when this
    // browser saw no bar last time (turned off, or dismissed this session): holding space for a bar that then
    // doesn't come moves the whole page up instead.
    if (!data) return expected && !dismissed ? <AnnouncementBar announcement={{ message: 'Farm-fresh groceries delivered to your doorstep, across Ghana.', secondary: '' }} placeholder /> : null
    if (!announcement || !shown) return null

    const dismissBanner = () => {
        setDismissed(announcement.message)
        try { sessionStorage.setItem('banner_dismissed', announcement.message) } catch { /* storage unavailable */ }
    }
    return <AnnouncementBar announcement={announcement} onDismiss={dismissBanner} compact={compact} />
}

// The bar itself; the admin preview renders it with unsaved changes.
// placeholder: the empty bar holding its space while the content loads.
export const AnnouncementBar = ({ announcement, onDismiss, placeholder = false, compact = false }: { announcement: Pick<Announcement, 'message' | 'secondary'>; onDismiss?: () => void; placeholder?: boolean; compact?: boolean }) => {
  return (
        <div aria-hidden={placeholder || undefined} className="store-announcement bg-linear-to-r from-app-green via-emerald-800 to-app-green text-white text-ui-caption relative overflow-hidden">
          <div className="flex-center max-w-7xl mx-auto pl-4 pr-9 sm:px-10 lg:px-8 py-2 gap-6">
            <div className="flex-center gap-2 min-w-0">
              {compact ? <TruckIcon className="size-4 shrink-0" aria-hidden="true" /> : <LeafIcon className="size-4 shrink-0" aria-hidden="true" />}
              {/* A non-breaking space keeps the line height while the message loads. */}
              <span className='font-medium truncate'>{!compact && /^Fresh groceries delivered across (Accra|Ghana)$/.test(announcement.message) ? 'Farm-fresh groceries delivered to your doorstep, across Ghana.' : announcement.message || ' '}</span>
            </div>
            {announcement.secondary && <>
            <span className='hidden sm:inline text-white/40' aria-hidden="true">| </span>
            <div className='hidden sm:flex items-center gap-2 min-w-0'>
                <ZapIcon className='size-3.5 fill-yellow-400 text-yellow shrink-0' aria-hidden="true"/>
                <span className="truncate">{announcement.secondary}</span>
            </div>
            </>}
          </div>
          {!placeholder && <button
            aria-label="Dismiss announcement"
            className="absolute right-2 top-1/2 -translate-y-1/2 hover:bg-white/10 rounded-full transition-colors p-1"
            onClick={onDismiss}
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </button>}
        </div>
  );
}

export default Banner
