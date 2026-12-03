import { useEffect, useState } from 'react'

/** The time left to answer an automatic request. */
export default function Countdown({ until }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const seconds = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000))
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return <p className="offer__timer">Answer within {clock}</p>
}
