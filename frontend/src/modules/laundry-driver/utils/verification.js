import { shortDate } from './utils.js'

export const VEHICLE_TYPES = [
  { id: 'two_wheeler', label: 'Two wheeler' },
  { id: 'three_wheeler', label: 'Three wheeler' },
  { id: 'four_wheeler', label: 'Four wheeler' },
  { id: 'van', label: 'Van' },
]

// Must match the rules in Backend/src/services/verification.js.
export const ID_TYPES = {
  aadhaar: { label: 'Aadhaar card', needsBack: true, placeholder: '12-digit Aadhaar number', maxLength: 14 },
  pan: { label: 'PAN card', needsBack: false, placeholder: 'ABCDE1234F', maxLength: 10 },
  voter: { label: 'Voter ID', needsBack: true, placeholder: 'ABC1234567', maxLength: 10 },
  passport: { label: 'Passport', needsBack: true, placeholder: 'A1234567', maxLength: 8 },
}

export const STEPS = [
  { id: 'personal', label: 'Personal details', icon: 'user', hint: 'Date of birth and address' },
  { id: 'selfie', label: 'Selfie photo', icon: 'camera', hint: 'A clear photo of your face' },
  { id: 'identity', label: 'Identity proof', icon: 'shield', hint: 'Aadhaar, PAN, Voter ID or passport' },
  { id: 'licence', label: 'Driving licence', icon: 'file', hint: 'Both sides and expiry date' },
  { id: 'registration', label: 'Vehicle registration (RC)', icon: 'truck', hint: 'Number plate and RC photo' },
]

export const STATE_TEXT = {
  draft: {
    tone: 'blue',
    title: 'Complete your verification',
    text: 'Add your details and documents, then submit them. Jobs start after approval.',
    action: 'Continue verification',
  },
  submitted: {
    tone: 'amber',
    title: 'Under review',
    text: 'We are checking your details. This screen updates on its own.',
    action: 'View what you sent',
  },
  changes_requested: {
    tone: 'red',
    title: 'Changes needed',
    text: 'Fix the items marked in red, then submit again.',
    action: 'Fix and resubmit',
  },
  rejected: {
    tone: 'red',
    title: 'Application not approved',
    text: 'Contact support if you think this is a mistake.',
    action: 'View details',
  },
  approved: {
    tone: 'green',
    title: 'You are verified',
    text: 'Your account is approved for pickups and deliveries.',
    action: 'View verification',
  },
}

/** "12 Apr 2027" */
export const fullDate = (day) => `${shortDate(day)} ${day.slice(0, 4)}`

export const isStepDone = (driver, id) =>
  id === 'personal'
    ? driver.personal.complete
    : driver.documents.find((d) => d.type === id).complete

/** The badge and second line of a step in the checklist. */
export function stepStatus(driver, step) {
  const todo = { tone: 'grey', label: 'To do', detail: step.hint }
  const underReview = driver.verification.state === 'submitted' || driver.status === 'approved'

  if (step.id === 'personal') {
    if (!driver.personal.complete) return todo
    return { tone: 'blue', label: 'Added', detail: driver.personal.city }
  }

  const document = driver.documents.find((d) => d.type === step.id)
  if (document.status === 'rejected') {
    return { tone: 'red', label: 'Redo', detail: document.reason || 'Upload it again' }
  }
  if (step.id === 'licence' && driver.status === 'approved' && document.status !== 'pending') {
    const { expired, expiring, expiresOn } = driver.licence
    if (expired) return { tone: 'red', label: 'Expired', detail: `Expired ${fullDate(expiresOn)}` }
    if (expiring) return { tone: 'amber', label: 'Renew', detail: `Expires ${fullDate(expiresOn)}` }
  }
  // A verified document can still miss details that are now required.
  if (document.status === 'missing' || (!document.complete && document.editable)) return todo
  if (document.status === 'verified') {
    return { tone: 'green', label: 'Verified', detail: document.number || 'Checked by our team' }
  }
  return {
    tone: underReview ? 'amber' : 'blue',
    label: underReview ? 'In review' : 'Added',
    detail: document.number || `Uploaded ${shortDate(document.uploadedAt.slice(0, 10))}`,
  }
}

/** Things an approved driver has to know about. */
export function approvedAlerts(driver) {
  const { expired, expiring, expiresOn } = driver.licence
  const licence = driver.documents.find((d) => d.type === 'licence')
  const alerts = []

  if (licence.status === 'pending') {
    alerts.push({
      tone: expired ? 'red' : 'amber',
      text: expired
        ? 'Your new licence is being reviewed. You can go online once it is approved.'
        : 'Your new licence is being reviewed.',
    })
  } else if (expired) {
    alerts.push({
      tone: 'red',
      text: `Your licence expired on ${fullDate(expiresOn)}. Upload the renewed one to go online.`,
    })
  } else if (expiring) {
    alerts.push({ tone: 'amber', text: `Your licence expires on ${fullDate(expiresOn)}. Renew it soon.` })
  }

  for (const document of driver.documents) {
    if (document.status === 'rejected') {
      alerts.push({ tone: 'red', text: `${document.label} was rejected. Upload it again.` })
    }
  }
  return alerts
}
