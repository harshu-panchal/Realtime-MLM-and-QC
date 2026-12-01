import { mediaUrl } from '../api/api.js'
import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import Modal, { ConfirmModal } from '../components/Modal.jsx'
import { LoadState, PageHeader, Stale, Toggle } from '../components/ui.jsx'

const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const nameOf = (banner) => banner.title || banner.tag || 'Picture banner'

export default function Banners() {
  const { data, error, reload, replace } = useResource('/banners')
  const [run, busy] = useAction()
  // { type: 'edit' | 'delete', banner }, where no banner means a new one.
  const [dialog, setDialog] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const change = async (path, options) => {
    const result = await run(`/banners${path}`, options)
    if (result) {
      replace(result)
      setDialog(null)
    }
  }

  return (
    <>
      <PageHeader title="Banners" subtitle="Shown on the home screen of the customer app.">
        <button type="button" className="button button--blue" onClick={() => setDialog({ type: 'edit' })}>
          + Add banner
        </button>
      </PageHeader>
      <Stale error={error} />

      {data.banners.length === 0 && (
        <p className="card empty">No banners yet. The customer app hides this section.</p>
      )}

      <ul className="banner-list">
        {data.banners.map((banner) => (
          <li key={banner.id} className="card block">
            <div className={`banner-preview banner-preview--${banner.theme}`}>
              {banner.imageUrl && <img src={mediaUrl(banner.imageUrl)} alt="" />}
              {(banner.tag || banner.title || banner.note) && (
                <div>
                  {banner.tag && <span>{banner.tag}</span>}
                  <strong>{banner.title}</strong>
                  <p>{banner.note}</p>
                </div>
              )}
            </div>
            <p className="hint">Opens: {data.categories[banner.category]}</p>
            <div className="banner-actions">
              <Toggle
                on={banner.active}
                label={`Show ${nameOf(banner)}`}
                disabled={busy}
                onClick={() =>
                  change(`/${banner.id}`, {
                    method: 'PATCH',
                    body: { active: !banner.active },
                    message: banner.active ? 'Banner hidden' : 'Banner is live',
                  })
                }
              />
              <button
                type="button"
                className="button button--soft button--small"
                onClick={() => setDialog({ type: 'edit', banner })}
              >
                Edit
              </button>
              <button
                type="button"
                className="button button--danger-outline button--small"
                onClick={() => setDialog({ type: 'delete', banner })}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      {dialog?.type === 'edit' && (
        <BannerForm
          banner={dialog.banner}
          options={data}
          busy={busy}
          onSubmit={(body) =>
            dialog.banner
              ? change(`/${dialog.banner.id}`, { method: 'PUT', body, message: 'Banner saved' })
              : change('', { method: 'POST', body, message: 'Banner added' })
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmModal
          title="Delete banner"
          message={`"${nameOf(dialog.banner)}" will be removed from the customer app. This cannot be undone.`}
          confirmLabel="Delete banner"
          danger
          busy={busy}
          onConfirm={() => change(`/${dialog.banner.id}`, { method: 'DELETE', message: 'Banner deleted' })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}

function BannerForm({ banner, options, busy, onSubmit, onClose }) {
  const [values, setValues] = useState(() => ({
    tag: banner?.tag ?? '',
    title: banner?.title ?? '',
    note: banner?.note ?? '',
    theme: banner?.theme ?? Object.keys(options.themes)[0],
    category: banner?.category ?? Object.keys(options.categories)[0],
  }))
  const [image, setImage] = useState(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [problem, setProblem] = useState('')

  const field = (name) => ({
    value: values[name],
    maxLength: options.limits[name],
    onChange: (e) => setValues((v) => ({ ...v, [name]: e.target.value })),
  })

  const chooseImage = (event) => {
    const file = event.target.files[0] ?? null
    const tooLarge = file && file.size > MAX_IMAGE_BYTES
    if (tooLarge) event.target.value = ''
    setProblem(tooLarge ? 'The picture must be smaller than 2 MB' : '')
    setImage(tooLarge ? null : file)
  }

  const submit = (event) => {
    event.preventDefault()
    const keepsImage = banner?.imageUrl && !removeImage
    if (!values.title.trim() && !image && !keepsImage) {
      setProblem('Add a title or a picture')
      return
    }
    const body = new FormData()
    for (const [name, value] of Object.entries(values)) body.append(name, value)
    if (removeImage) body.append('removeImage', 'true')
    if (image) body.append('image', image)
    onSubmit(body)
  }

  return (
    <Modal title={banner ? 'Edit banner' : 'Add banner'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          Title
          <input placeholder="₹40 off your laundry" {...field('title')} />
        </label>
        <label className="field">
          Small label (optional)
          <input placeholder="Code FRESH40" {...field('tag')} />
        </label>
        <label className="field">
          Description (optional)
          <input placeholder="On orders of ₹200 or more" {...field('note')} />
        </label>
        <label className="field">
          Picture (optional, JPG, PNG or WEBP up to 2 MB, wide shape works best)
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} />
        </label>
        {banner?.imageUrl && !image && (
          <label className="check">
            <input type="checkbox" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} />
            Remove the current picture
          </label>
        )}
        <label className="field">
          Colour (used when there is no picture)
          <select {...field('theme')}>
            {Object.entries(options.themes).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Tapping the banner opens
          <select {...field('category')}>
            {Object.entries(options.categories).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className="button button--blue button--block" disabled={busy}>
          {banner ? 'Save banner' : 'Add banner'}
        </button>
      </form>
    </Modal>
  )
}
