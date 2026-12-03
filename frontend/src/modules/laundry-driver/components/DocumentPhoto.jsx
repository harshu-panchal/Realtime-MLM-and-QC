import { useEffect, useState } from 'react'
import { useSession } from '../context/session.jsx'
import Icon from './Icon.jsx'

const MAX_BYTES = 10 * 1024 * 1024

/** A local address for the chosen file, or for the one already on the server. */
function usePreview(file, savedPath) {
  const { request } = useSession()
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    let url = ''
    let active = true
    const show = (blob) => {
      if (!active) return
      url = URL.createObjectURL(blob)
      setPreview({ url, isImage: blob.type.startsWith('image/') })
    }

    setPreview(null)
    if (file) show(file)
    // The preview is a convenience, so the form still works if it cannot load.
    else if (savedPath) request(savedPath, { file: true }).then(show).catch(() => {})

    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, savedPath, request])

  return preview
}

/**
 * One side of a document. Without `onSelect` it only shows what was uploaded.
 * `camera` opens the front ("user") camera for selfies.
 */
export default function DocumentPhoto({ label, file, savedPath, camera, onSelect, onError }) {
  const preview = usePreview(file, savedPath)
  const added = Boolean(file || savedPath)
  const Frame = onSelect ? 'label' : 'div'

  return (
    <Frame className={added ? 'capture capture--added' : 'capture'}>
      {preview?.isImage && <img src={preview.url} alt={label} />}
      {preview && !preview.isImage && (
        <span className="capture__empty">
          <Icon name="file" size={30} />
          PDF added
        </span>
      )}
      {!preview && (
        <span className="capture__empty">
          <Icon name="camera" size={30} />
          {added ? 'Loading…' : onSelect ? 'Tap to add' : 'Not added'}
        </span>
      )}
      <span className="capture__label">
        {label}
        {onSelect && added && <em>Change</em>}
      </span>
      {onSelect && (
        <input
          type="file"
          className="sr-only"
          accept={`image/jpeg,image/png,image/webp${camera ? '' : ',application/pdf'}`}
          capture={camera}
          aria-label={label}
          onChange={(event) => {
            const chosen = event.target.files[0]
            event.target.value = ''
            if (!chosen) return
            if (chosen.size > MAX_BYTES) onError('The file must be smaller than 10 MB')
            else onSelect(chosen)
          }}
        />
      )}
    </Frame>
  )
}
