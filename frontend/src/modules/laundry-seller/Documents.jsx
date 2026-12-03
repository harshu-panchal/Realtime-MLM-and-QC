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
      <h2>Documents</h2>
      <p className="ls-muted">JPG, PNG, WEBP or PDF, up to 10 MB each.</p>
      {shop.documents.map((doc) => (
        <label key={doc.type} className="ls-line">
          <span>
            <strong>
              {doc.label}
              {!doc.required && ' (optional)'}
            </strong>
            <br />
            <span className="ls-muted">{doc.uploadedAt ? 'Uploaded' : 'Not uploaded'}</span>
          </span>
          <span className="ls-soft">
            {doc.uploadedAt ? 'Replace' : 'Upload'}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={upload(doc.type)} />
          </span>
        </label>
      ))}
    </section>
  )
}
