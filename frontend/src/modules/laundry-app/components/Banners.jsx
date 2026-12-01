import { useEffect, useRef, useState } from 'react'
import { fetchBanners } from '../api/banners.js'
import Icon from './Icon.jsx'

const INTERVAL_MS = 4500

const ICONS = {
  'wash-iron': 'washer',
  'by-weight': 'washer',
  'dry-clean': 'hanger',
  ironing: 'iron',
  packages: 'star',
  premium: 'star',
}

// Kept so that returning to the home screen shows the banners straight away.
let lastBanners = []

export default function Banners({ onSelect }) {
  const trackRef = useRef(null)
  const [banners, setBanners] = useState(lastBanners)
  const [active, setActive] = useState(0)
  const [paused, setPaused] = useState(false)
  const count = banners.length

  useEffect(() => {
    let cancelled = false
    fetchBanners()
      .then((list) => {
        lastBanners = list
        if (!cancelled) setBanners(list)
      })
      // The home screen works without banners, so a failure is not shown.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // How far the track has to scroll to show a slide.
  const offsetOf = (index) => {
    const slides = trackRef.current.children
    return slides[index].offsetLeft - slides[0].offsetLeft
  }

  const show = (index) => trackRef.current.scrollTo({ left: offsetOf(index), behavior: 'smooth' })

  // Follows swipes as well as automatic moves.
  const handleScroll = () => {
    if (count < 2) return
    setActive(Math.round(trackRef.current.scrollLeft / offsetOf(1)))
  }

  useEffect(() => {
    if (count < 2 || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setTimeout(() => show((active + 1) % count), INTERVAL_MS)
    return () => clearTimeout(timer)
  }, [active, paused, count])

  if (!count) return null

  return (
    <section
      className="banners"
      aria-label="Offers"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="banners__track" ref={trackRef} onScroll={handleScroll}>
        {banners.map((banner) => {
          const hasText = banner.tag || banner.title || banner.note
          return (
            <button
              type="button"
              key={banner.id}
              className={`promo promo--${banner.theme}${banner.imageUrl ? ' promo--image' : ''}`}
              aria-label={hasText ? undefined : 'View offer'}
              onClick={() => onSelect(banner.category)}
            >
              {banner.imageUrl && <img src={banner.imageUrl} alt="" />}
              {hasText && (
                <span className="promo__text">
                  {banner.tag && <span className="promo__tag">{banner.tag}</span>}
                  {banner.title && <strong>{banner.title}</strong>}
                  {banner.note && <span className="promo__note">{banner.note}</span>}
                </span>
              )}
              {!banner.imageUrl && (
                <span className="promo__art">
                  <Icon name={ICONS[banner.category]} size={40} strokeWidth={1.6} />
                </span>
              )}
            </button>
          )
        })}
      </div>

      {count > 1 && (
        <div className="banners__dots">
          {banners.map((banner, i) => (
            <button
              type="button"
              key={banner.id}
              aria-label={`Show offer ${i + 1} of ${count}`}
              aria-current={i === active}
              onClick={() => show(i)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
