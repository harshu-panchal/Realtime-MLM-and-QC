import { useState } from 'react'
import { ChevronLeft, ChevronRight, FileText, LogOut, MapPin, Phone, Store, User, Wallet } from 'lucide-react'
import ShopForm from './ShopForm.jsx'
import Documents from './Documents.jsx'
import PayTo from './PayTo.jsx'

const SECTIONS = {
  shop: ['Shop details', 'Name, address and location', Store],
  documents: ['Documents', 'ID proof and shop photo', FileText],
  payment: ['Payment details', 'UPI or bank account', Wallet],
}

export default function Profile({ shop, act, onLogout }) {
  const [section, setSection] = useState(null)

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
      </>
    )
  }

  return (
    <>
      <section className="ls-card">
        <div className="ls-person">
          <span className="ls-avatar ls-avatar--large">{shop.name.charAt(0)}</span>
          <div>
            <h2>{shop.name}</h2>
            <span className="ls-badge ls-badge--green">Verified seller</span>
          </div>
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
            {shop.zone && ` · ${shop.zone}`}
          </li>
        </ul>
      </section>

      <section className="ls-card">
        <div className="ls-line">
          <div>
            <strong>{shop.open ? 'Taking orders' : 'Shop closed'}</strong>
            <p className="ls-muted">
              {shop.open ? 'Customers in your zone can book you.' : 'Customers do not see your shop.'}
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
          <button key={id} type="button" onClick={() => setSection(id)}>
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
