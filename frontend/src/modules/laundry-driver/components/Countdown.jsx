import { useEffect, useRef, useState } from 'react'

/** The time left to answer an automatic or zone request, aligned to server time when provided. */
export default function Countdown({ until, serverNow }) {
  const skewRef = useRef(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const serverMs = serverNow ? new Date(serverNow).getTime() : NaN
    skewRef.current = Number.isFinite(serverMs) ? serverMs - Date.now() : 0
  }, [serverNow])

  useEffect(() => {
    const targetMs = new Date(until).getTime()
    if (!Number.isFinite(targetMs)) return undefined

    let prevLeft = null
    const sync = () => {
      const currentNow = Date.now() + skewRef.current
      const nextLeft = Math.max(0, Math.ceil((targetMs - currentNow) / 1000))
      if (nextLeft !== prevLeft) {
        prevLeft = nextLeft
        setNow(currentNow)
      }
    }

    const timer = setInterval(sync, 250)
    return () => clearInterval(timer)
  }, [until])

  const ms = new Date(until).getTime() - now
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return <p className="offer__timer">Answer within {clock}</p>
}
