import { useCallback, useEffect, useRef, useState } from 'react'
import { Redirect, useRouter } from '../routes/router.jsx'
import { describePosition, getPosition } from '@modules/laundry-app/api/geo.js'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import { dayKey } from '../utils/utils.js'
import { ID_TYPES, STEPS, VEHICLE_TYPES, fullDate } from '../utils/verification.js'
import DocumentPhoto from '../components/DocumentPhoto.jsx'
import Header from '../components/Header.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import { useToast } from '../components/Toast.jsx'

const TIPS = {
  selfie: ['Face the camera in good light', 'No cap, mask or dark glasses'],
  identity: ['All four corners visible', 'Text sharp and readable, with no glare'],
  licence: ['Photograph the original, not a copy', 'Number and expiry date must be readable'],
  registration: ['The number plate on the RC must match the one you enter'],
}

export default function VerificationStep({ stepId }) {
  const { driver } = useSession()
  const { error, reload } = useResource('/me')
  const step = STEPS.find((s) => s.id === stepId)

  if (!step) return <Redirect to="/verification" />

  return (
    <main className="screen">
      <Header title={step.label} fallback="/verification" />
      {!driver ? (
        <div className="screen__scroll">
          <LoadState error={error} onRetry={reload} />
        </div>
      ) : step.id === 'personal' ? (
        <PersonalForm driver={driver} />
      ) : (
        <DocumentForm driver={driver} document={driver.documents.find((d) => d.type === step.id)} />
      )}
    </main>
  )
}

/** Sends a form, then returns to the checklist. */
function useSave() {
  const { request } = useSession()
  const { back } = useRouter()
  const showToast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (path, options) => {
    setBusy(true)
    setError('')
    try {
      await request(path, options)
      showToast('Saved')
      back('/verification')
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return { save, busy, error, setError }
}

function StepForm({ editable, busy, error, onSubmit, children }) {
  return (
    <form
      className="screen__form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <div className="screen__scroll step-form">
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
      {editable && (
        <footer className="screen__footer">
          <button type="submit" className="button button--ink" disabled={busy}>
            {busy ? <span className="spinner" aria-label="Saving" /> : 'Save'}
          </button>
        </footer>
      )}
    </form>
  )
}

const Locked = () => <p className="step-form__locked">These details are locked and cannot be changed now.</p>

function PersonalForm({ driver }) {
  const { personal } = driver
  const { save, busy, error, setError } = useSave()
  const [locating, setLocating] = useState(false)
  const autoTriedRef = useRef(false)
  const [values, setValues] = useState(() => ({
    dob: personal.dob,
    address: personal.address,
    city: personal.city,
    pincode: personal.pincode,
    emergencyPhone: personal.emergencyPhone,
  }))

  const detectAddress = useCallback(
    async ({ silent = false } = {}) => {
      if (!personal.editable) return
      setLocating(true)
      if (!silent) setError('')
      try {
        const pos = await getPosition()
        const fields = await describePosition(pos)
        setValues((v) => ({
          ...v,
          address: silent && v.address.trim() ? v.address : fields.line,
          city: silent && v.city.trim() ? v.city : fields.city || fields.area,
          pincode: silent && v.pincode.trim() ? v.pincode : fields.pincode || v.pincode,
        }))
      } catch (err) {
        if (!silent) setError(err.message)
      } finally {
        setLocating(false)
      }
    },
    [personal.editable, setError],
  )

  useEffect(() => {
    if (!personal.editable || autoTriedRef.current) return
    if (personal.address || personal.city || personal.pincode) return
    autoTriedRef.current = true
    detectAddress({ silent: true })
  }, [personal.editable, personal.address, personal.city, personal.pincode, detectAddress])

  const field = (name) => ({
    value: values[name],
    disabled: !personal.editable,
    onChange: (event) => {
      setValues((v) => ({ ...v, [name]: event.target.value }))
      setError('')
    },
  })

  return (
    <StepForm
      editable={personal.editable}
      busy={busy}
      error={error}
      onSubmit={() => save('/me/personal', { method: 'PUT', body: values })}
    >
      {!personal.editable && <Locked />}
      {personal.editable && (
        <button
          type="button"
          className="button button--soft"
          disabled={locating || busy}
          onClick={() => detectAddress({ silent: false })}
        >
          <Icon name="pin" size={18} />
          {locating ? 'Detecting current location…' : 'Use my current location'}
        </button>
      )}
      <label className="field">
        Full name
        <input value={driver.name} disabled />
      </label>
      <label className="field">
        Date of birth
        <input type="date" max={dayKey(Date.now())} {...field('dob')} />
      </label>
      <label className="field">
        Home address
        <textarea rows={3} maxLength={200} autoComplete="street-address" {...field('address')} />
      </label>
      <div className="step-form__pair">
        <label className="field">
          City
          <input maxLength={60} autoComplete="address-level2" {...field('city')} />
        </label>
        <label className="field">
          PIN code
          <input inputMode="numeric" maxLength={6} autoComplete="postal-code" {...field('pincode')} />
        </label>
      </div>
      <label className="field">
        Emergency contact number
        <input type="tel" inputMode="numeric" maxLength={15} {...field('emergencyPhone')} />
      </label>
    </StepForm>
  )
}

function DocumentForm({ driver, document }) {
  const { type, editable, status } = document
  const { save, busy, error, setError } = useSave()
  const [idType, setIdType] = useState(document.idType || 'aadhaar')
  // A saved Aadhaar number is masked, so it has to be typed again.
  const [number, setNumber] = useState(document.idType === 'aadhaar' && editable ? '' : document.number)
  const [expiresOn, setExpiresOn] = useState(document.expiresOn)
  const [vehicleType, setVehicleType] = useState(driver.vehicle.type)
  const [plate, setPlate] = useState(driver.vehicle.plate)
  const [front, setFront] = useState(null)
  const [back, setBack] = useState(null)

  const vehicleLocked = driver.status === 'approved' && Boolean(driver.vehicle.plate)
  const needsBack = type === 'licence' || (type === 'identity' && ID_TYPES[idType].needsBack)
  const takesBack = needsBack || type === 'registration'
  // Old photos stay only while they still show the same, accepted document.
  const keepsSaved =
    !editable ||
    (status !== 'rejected' &&
      !(driver.status === 'approved' && status === 'verified') &&
      (type !== 'identity' || idType === document.idType))

  const saved = (side, exists) =>
    exists && keepsSaved ? `/me/documents/${type}/${side}?v=${document.uploadedAt}` : null

  const edit = (setter) => (event) => {
    setter(event.target.value)
    setError('')
  }
  const choose = (setter) => (file) => {
    setter(file)
    setError('')
  }

  const submit = () => {
    if (!front && !saved('front', document.hasFront)) return setError('Add a photo of the front')
    if (needsBack && !back && !saved('back', document.hasBack)) {
      return setError('Add a photo of the back')
    }
    const body = new FormData()
    const fields = {
      identity: { idType, number },
      licence: { number, expiresOn },
      registration: { vehicleType, plate },
    }[type]
    Object.entries(fields ?? {}).forEach(([key, value]) => body.append(key, value))
    if (front) body.append('front', front)
    if (back && takesBack) body.append('back', back)
    return save(`/me/documents/${type}`, { method: 'POST', body })
  }

  return (
    <StepForm editable={editable} busy={busy} error={error} onSubmit={submit}>
      {status === 'rejected' && (
        <div className="status status--red">
          <h2>Rejected</h2>
          <p className="status__note">{document.reason || 'Upload this document again.'}</p>
        </div>
      )}
      {!editable && <Locked />}

      {type === 'identity' && (
        <>
          <label className="field">
            Type of ID
            <select
              value={idType}
              disabled={!editable}
              onChange={(e) => {
                setIdType(e.target.value)
                setNumber('')
                setFront(null)
                setBack(null)
                setError('')
              }}
            >
              {Object.entries(ID_TYPES).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {ID_TYPES[idType].label} number
            <input
              autoComplete="off"
              spellCheck="false"
              autoCapitalize="characters"
              maxLength={ID_TYPES[idType].maxLength}
              placeholder={ID_TYPES[idType].placeholder}
              disabled={!editable}
              value={number}
              onChange={(e) => {
                setNumber(e.target.value.toUpperCase())
                setError('')
              }}
            />
          </label>
          {idType === 'aadhaar' && editable && (
            <p className="step-form__hint">
              Only the last four digits are saved. Upload a masked Aadhaar if you have one.
            </p>
          )}
        </>
      )}

      {type === 'licence' && (
        <>
          <label className="field">
            Licence number
            <input
              autoComplete="off"
              spellCheck="false"
              autoCapitalize="characters"
              maxLength={20}
              placeholder="MP09 20190012345"
              disabled={!editable}
              value={number}
              onChange={(e) => {
                setNumber(e.target.value.toUpperCase())
                setError('')
              }}
            />
          </label>
          <label className="field">
            Valid until
            <input
              type="date"
              min={dayKey(Date.now())}
              disabled={!editable}
              value={expiresOn}
              onChange={edit(setExpiresOn)}
            />
          </label>
          {!editable && driver.licence.expiresOn && (
            <p className="step-form__hint">Verified until {fullDate(driver.licence.expiresOn)}.</p>
          )}
        </>
      )}

      {type === 'registration' && (
        <div className="step-form__pair">
          <label className="field">
            Vehicle type
            <select value={vehicleType} disabled={!editable || vehicleLocked} onChange={edit(setVehicleType)}>
              {VEHICLE_TYPES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Number plate
            <input
              autoComplete="off"
              spellCheck="false"
              autoCapitalize="characters"
              maxLength={14}
              placeholder="MP09 AB 1234"
              disabled={!editable || vehicleLocked}
              value={plate}
              onChange={(e) => {
                setPlate(e.target.value.toUpperCase())
                setError('')
              }}
            />
          </label>
        </div>
      )}

      <div className={takesBack ? 'captures captures--pair' : 'captures'}>
        <DocumentPhoto
          label={type === 'selfie' ? 'Your selfie' : 'Front side'}
          camera={type === 'selfie' ? 'user' : undefined}
          file={front}
          savedPath={saved('front', document.hasFront)}
          onSelect={editable ? choose(setFront) : undefined}
          onError={setError}
        />
        {takesBack && (
          <DocumentPhoto
            label={needsBack ? 'Back side' : 'Back side (optional)'}
            file={back}
            savedPath={saved('back', document.hasBack)}
            onSelect={editable ? choose(setBack) : undefined}
            onError={setError}
          />
        )}
      </div>

      {editable && (
        <ul className="tips">
          {TIPS[type].map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      )}
    </StepForm>
  )
}
