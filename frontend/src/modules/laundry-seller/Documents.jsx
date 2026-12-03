import { CircleCheck, FileUp, Upload } from 'lucide-react'

/** The papers the admin checks before approving a shop. */
export default function Documents({ shop, act }) {
  const upload = (type) => async (event) => {
    const input = event.target
    const file = input.files[0]
    if (!file) return
    // Replacing a paper hides an approved shop until it is checked.
    const ok =
      shop.status !== 'approved' ||
      window.confirm('Your shop will be hidden until the admin approves it again. Continue?')
    if (ok) {
      const body = new FormData()
      body.append('file', file)
      await act(`/me/documents/${type}`, { method: 'PUT', body })
    }
    input.value = ''
  }

  return (
    <section className="ls-card">
      <div>
        <h2>Documents</h2>
        <p className="ls-muted">JPG, PNG, WEBP or PDF, up to 10 MB each.</p>
      </div>
      {shop.documents.map((doc) => (
        <label key={doc.type} className={`ls-upload${doc.uploadedAt ? ' is-done' : ''}`}>
          <span className="ls-upload__icon">{doc.uploadedAt ? <CircleCheck size={20} /> : <FileUp size={20} />}</span>
          <span className="ls-upload__text">
            <strong>{doc.label}</strong>
            <span className="ls-muted">
              {doc.uploadedAt ? 'Uploaded' : doc.required ? 'Required' : 'Optional'}
            </span>
          </span>
          <span className="ls-upload__action">
            <Upload size={14} /> {doc.uploadedAt ? 'Replace' : 'Upload'}
          </span>
          <input
            type="file"
            className="ls-sr"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={upload(doc.type)}
          />
        </label>
      ))}
    </section>
  )
}
