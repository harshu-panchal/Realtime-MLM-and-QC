import { useEffect } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { momentOf } from '../utils/utils.js'
import FlowHeader from '../components/FlowHeader.jsx'
import LoadState from '../components/LoadState.jsx'

/** Every update the app has sent, newest first: the in-app notification history. */
export default function Notifications() {
  const { navigate } = useRouter()
  const { request } = useStore()
  const { data, error, reload } = useResource('/notifications')

  // Opening the list marks everything as read.
  useEffect(() => {
    if (data?.unread) request('/notifications/read', { method: 'POST', body: {} }).catch(() => {})
  }, [data?.unread, request])

  return (
    <main className="screen">
      <FlowHeader title="Notifications" fallback="/account" />
      <div className="screen__scroll">
        {!data && <LoadState error={error} onRetry={reload} />}
        {data?.notifications.length === 0 && <p className="muted">No notifications yet.</p>}
        <ul className="notifications">
          {data?.notifications.map((n) => (
            <li key={n.id} className={n.read ? undefined : 'is-unread'}>
              <button type="button" onClick={() => n.orderCode && navigate(`/orders/${n.orderCode}`)}>
                <strong>{n.title}</strong>
                <span>{n.body}</span>
                <time>{momentOf(n.at)}</time>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
