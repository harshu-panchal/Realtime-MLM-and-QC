import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Camera, ChevronLeft, ChevronRight, FileText, LogOut, MapPin, PackageCheck, Pencil, Phone, ShieldCheck, Store, User, Wallet } from 'lucide-react'
import Avatar from './Avatar.jsx'
import ShopForm from './ShopForm.jsx'
import Documents from './Documents.jsx'
import PayTo from './PayTo.jsx'
import Preferences from './Preferences.jsx'

const SECTIONS = {
  shop: ['Shop details', 'Name, address and location', Store],
  documents: ['Documents', 'ID proof and shop photo', FileText],
  payment: ['Payment details', 'UPI or bank account', Wallet],
  logistics: ['Pickup & delivery preferences', 'Drop-off, collection, hours and charges', PackageCheck],
  privacy: ['Privacy Policy', 'How we use and protect your shop data', ShieldCheck],
}

export default function Profile({ shop, act, request, onLogout }) {
  const [section, setSection] = useState(null)
  const [uploading, setUploading] = useState(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // Privacy Policy is its own page (/laundaryseller/privacy). Mark this entry so Back lands on Profile again.
  const openPrivacy = async () => {
    await navigate(pathname, { replace: true, state: { tab: 'profile' } })
    navigate(`${pathname.replace(/\/+$/, '')}/privacy`)
  }

  const changePhoto = async (event) => {
    const input = event.target
    const file = input.files[0]
    if (!file) return
    const body = new FormData()
    body.append('file', file)
    setUploading(true)
    await act('/me/photo', { method: 'PUT', body })
    setUploading(false)
    input.value = ''
  }

  if (section) {
    return (
      <>
        <button type="button" className="ls-back" onClick={() => setSection(null)}>
          <ChevronLeft size={18} /> Profile
        </button>
        {section === 'shop' && (
          <>
            <p className="ls-note">Changing the shop name or location sends it for approval again.</p>
            <ShopForm shop={shop} act={act} />
          </>
        )}
        {section === 'documents' && <Documents shop={shop} act={act} />}
        {section === 'payment' && <PayTo shop={shop} act={act} />}
        {section === 'logistics' && <Preferences request={request} />}
      </>
    )
  }

  return (
    <>
      <section className="ls-card">
        <div className="ls-person">
          <label className="ls-photo">
            <Avatar shop={shop} className="ls-avatar--large" />
            <span className="ls-photo__badge">
              <Camera size={14} />
            </span>
            <input
              type="file"
              className="ls-sr"
              aria-label={shop.photo ? 'Change profile photo' : 'Add profile photo'}
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={changePhoto}
            />
          </label>
          <div className="ls-person__name">
            <h2>{shop.name}</h2>
            <span className="ls-badge ls-badge--green">Verified seller</span>
            <span className="ls-muted">
              {uploading ? 'Uploading…' : `Tap the photo to ${shop.photo ? 'change' : 'add'} it`}
            </span>
          </div>
          <button type="button" className="ls-soft ls-edit" onClick={() => setSection('shop')}>
            <Pencil size={14} /> Edit
          </button>
        </div>
        <ul className="ls-facts">
          <li>
            <User size={16} /> {shop.ownerName}
          </li>
          <li>
            <Phone size={16} /> {shop.phone}
          </li>
          <li>
            <MapPin size={16} /> {shop.address}
          </li>
        </ul>
      </section>

      <section className="ls-card">
        <div className="ls-line">
          <div>
            <strong>{shop.open ? 'Taking orders' : 'Shop closed'}</strong>
            <p className="ls-muted">
              {shop.open ? 'Customers nearby can book you.' : 'Customers do not see your shop.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={shop.open}
            aria-label="Taking orders"
            className="ls-switch"
            onClick={() => act('/me/open', { method: 'PATCH', body: { open: !shop.open } })}
          />
        </div>
      </section>

      <nav className="ls-card ls-menu">
        {Object.entries(SECTIONS).map(([id, [title, note, Icon]]) => (
          <button key={id} type="button" onClick={() => (id === 'privacy' ? openPrivacy() : setSection(id))}>
            <span className="ls-menu__icon">
              <Icon size={18} />
            </span>
            <span className="ls-menu__text">
              <strong>{title}</strong>
              <span className="ls-muted">{note}</span>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
      </nav>

      <button type="button" className="ls-logout" onClick={onLogout}>
        <LogOut size={18} /> Log out
      </button>
    </>
  )
}
