import { useState } from 'react'
import { useStore } from '../context/store.jsx'
import { initials } from '../utils/utils.js'
import { toPhoto } from '../utils/photo.js'
import Icon from './Icon.jsx'
import { useToast } from './Toast.jsx'

/** The customer's picture. Tapping it picks a new one. */
export default function ProfilePhoto() {
  const { customer, request } = useStore()
  const showToast = useToast()
  const [busy, setBusy] = useState(false)

  const save = async (makePhoto, message) => {
    setBusy(true)
    try {
      await request('/me/photo', { method: 'PUT', body: { photo: await makePhoto() } })
      showToast(message)
    } catch (err) {
      showToast(err.message)
    }
    setBusy(false)
  }

  const choose = (event) => {
    const file = event.target.files[0]
    // Cleared so the same picture can be picked again.
    event.target.value = ''
    if (file) save(() => toPhoto(file), 'Profile photo saved')
  }

  return (
    <span className="profile-photo">
      <label>
        <span className="avatar avatar--large">
          {busy ? (
            <span className="spinner" />
          ) : customer.photo ? (
            <img src={customer.photo} alt="" />
          ) : (
            initials(customer.name)
          )}
        </span>
        <span className="profile-photo__badge">
          <Icon name="camera" size={13} />
        </span>
        <input type="file" accept="image/*" aria-label="Change profile photo" disabled={busy} onChange={choose} />
      </label>
      {customer.photo && (
        <button type="button" className="text-button" disabled={busy} onClick={() => save(() => '', 'Photo removed')}>
          Remove
        </button>
      )}
    </span>
  )
}
