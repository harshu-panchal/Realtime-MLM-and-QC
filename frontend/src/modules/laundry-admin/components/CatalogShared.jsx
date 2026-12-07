import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../api/api.js'
import { Chips } from './ui.jsx'
import { MAX_IMAGE_BYTES, STATUS_FILTER_OPTIONS } from '../utils/catalogUtils.js'

export function CatalogToolbar({ search, onSearch, placeholder, status, onStatus, children }) {
  return (
    <div className="catalog-toolbar">
      <input
        type="search"
        className="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      {children}
      <Chips label="Filter by status" options={STATUS_FILTER_OPTIONS} value={status} onChange={onStatus} />
    </div>
  )
}

export function CatalogThumb({ item }) {
  if (item.imageUrl) {
    return <img className="catalog-thumb" src={mediaUrl(item.imageUrl)} alt={item.name} />
  }
  return (
    <span className="catalog-thumb catalog-thumb--placeholder" aria-hidden="true">
      {String(item.name || '?')
        .trim()
        .slice(0, 2)
        .toUpperCase()}
    </span>
  )
}

export function CatalogPagination({ page, pages, total, onPage }) {
  if (!pages || pages <= 1) return null
  return (
    <div className="catalog-pager">
      <span className="hint">
        Showing page {page} of {pages} ({total} total)
      </span>
      <div className="inline-actions">
        <button
          type="button"
          className="button button--soft button--small"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="button button--soft button--small"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}

export function ImageUploadField({ existingImageUrl, label = 'Image / Icon', onChange }) {
  const [removeImage, setRemoveImage] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [fileError, setFileError] = useState('')
  const objectUrlRef = useRef('')

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    }
  }, [])

  const shownUrl = previewUrl || (!removeImage && existingImageUrl ? mediaUrl(existingImageUrl) : '')

  const clearPreview = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = ''
    }
    setPreviewUrl('')
  }

  const handleFile = (event) => {
    const next = event.target.files?.[0] ?? null
    if (next && next.size > MAX_IMAGE_BYTES) {
      event.target.value = ''
      clearPreview()
      setFileError('Image must be smaller than 2 MB')
      onChange({ file: null, removeImage, error: 'Image must be smaller than 2 MB' })
      return
    }
    clearPreview()
    setFileError('')
    if (next) {
      const nextUrl = URL.createObjectURL(next)
      objectUrlRef.current = nextUrl
      setPreviewUrl(nextUrl)
      setRemoveImage(false)
      onChange({ file: next, removeImage: false, error: '' })
    } else {
      onChange({ file: null, removeImage, error: '' })
    }
  }

  return (
    <div className="field">
      <span>{label}</span>
      {shownUrl && (
        <div className="catalog-preview">
          <img src={shownUrl} alt="Preview" />
          <button
            type="button"
            className="text-button"
            onClick={() => {
              clearPreview()
              setFileError('')
              setRemoveImage(true)
              onChange({ file: null, removeImage: true, error: '' })
            }}
          >
            Remove image
          </button>
        </div>
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFile} />
      {fileError ? (
        <small className="form-error">{fileError}</small>
      ) : (
        <small className="hint">Optional JPG, PNG or WEBP up to 2 MB.</small>
      )}
    </div>
  )
}
