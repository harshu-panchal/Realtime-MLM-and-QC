import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck, X } from 'lucide-react'

const POLL_MS = 15000

const timeAgo = (iso) => {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))
  if (diffMin < 1) return 'Just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const hrs = Math.floor(diffMin / 60)
  if (hrs < 24) return `${hrs}h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

/**
 * Top-bar bell + modal sheet showing the shop's /api/seller/notifications inbox.
 * Keeps customer bookings, change requests, cancellations, and driver alerts accessible from any tab.
 */
export default function SellerNotifications({ request, onOpenOrders }) {
  const dialogRef = useRef(null)
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)
  const [marking, setMarking] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await request('/notifications')
      if (res) setData(res)
    } catch {
      // Polling fails silently; dashboard order polling continues independently.
    }
  }, [request])

  useEffect(() => {
    load()
    const timer = setInterval(load, POLL_MS)
    const onFocus = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const markAllRead = async () => {
    if (!data?.unread || marking) return
    setMarking(true)
    try {
      await request('/notifications/read', { method: 'POST', body: {} })
      setData((prev) =>
        prev
          ? {
              ...prev,
              unread: 0,
              notifications: prev.notifications.map((n) => ({ ...n, read: true })),
            }
          : prev,
      )
    } catch {
      // Non-fatal
    } finally {
      setMarking(false)
    }
  }

  const unread = data?.unread ?? 0
  const recent = (data?.notifications ?? []).slice(0, 20)

  return (
    <>
      <button
        type="button"
        className="ls-topbar__action ls-notif-btn"
        aria-label={unread > 0 ? `${unread} unread booking alerts` : 'Booking alerts'}
        onClick={() => {
          load()
          setOpen(true)
        }}
      >
        <Bell size={19} />
        {unread > 0 && <span className="ls-notif-btn__badge">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <dialog ref={dialogRef} className="ls-dialog" aria-label="Shop alerts" onClose={() => setOpen(false)}>
          <div className="ls-form">
            <div className="ls-line">
              <h2>Booking alerts</h2>
              <div className="ls-actions">
                {unread > 0 && (
                  <button type="button" className="ls-link" disabled={marking} onClick={markAllRead}>
                    <CheckCheck size={14} /> Mark read
                  </button>
                )}
                <button type="button" className="ls-icon" aria-label="Close alerts" onClick={() => setOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            {recent.length === 0 ? (
              <p className="ls-muted">No alerts yet. New orders and customer change requests appear here.</p>
            ) : (
              <ul className="ls-notif-list">
                {recent.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={item.read ? 'ls-notif-item' : 'ls-notif-item is-unread'}
                      onClick={() => {
                        if (!item.read) markAllRead()
                        setOpen(false)
                        onOpenOrders?.()
                      }}
                    >
                      <div className="ls-line">
                        <strong>{item.title}</strong>
                        <span className="ls-muted">{timeAgo(item.at)}</span>
                      </div>
                      {item.body && <p className="ls-muted">{item.body}</p>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </dialog>
      )}
    </>
  )
}
