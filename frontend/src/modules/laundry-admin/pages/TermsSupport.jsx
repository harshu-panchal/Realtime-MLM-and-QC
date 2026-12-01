import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useAction, useResource } from '../hooks/hooks.js'
import { shortDate } from '../utils/utils.js'
import { Chips, LoadState, PageHeader, Stale } from '../components/ui.jsx'

const AUDIENCES = [
  ['user', 'Customer (User App)'],
  ['driver', 'Driver Partner App'],
]

export default function TermsSupport() {
  const { query, navigate } = useRouter()
  const rawAudience = query.get('audience')
  const audience = rawAudience === 'driver' ? 'driver' : 'user'
  const { data, error, reload, replace } = useResource('/content')
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (values) => {
    const res = await run(`/content/${audience}`, {
      method: 'PUT',
      body: values,
      message: `${audience === 'user' ? 'Customer' : 'Driver'} terms & support saved`,
    })
    if (res) replace(res)
  }

  return (
    <>
      <PageHeader
        title="Terms & Support"
        subtitle="Manage Terms & Conditions, Privacy Policy and Helpline details separately for Customers and Drivers."
      />
      <Stale error={error} />

      <Chips
        label="Target app audience"
        options={AUDIENCES}
        value={audience}
        onChange={(next) => navigate(`/content?audience=${next}`, { replace: true })}
      />

      <AudienceEditor
        key={`${audience}:${JSON.stringify(data[audience])}`}
        audience={audience}
        initial={data[audience]}
        busy={busy}
        onSave={save}
      />
    </>
  )
}

function AudienceEditor({ audience, initial, busy, onSave }) {
  const [values, setValues] = useState(initial)
  const [formError, setFormError] = useState('')
  const isUser = audience === 'user'

  const set = (key, val) => {
    setValues((v) => ({ ...v, [key]: val }))
    setFormError('')
  }

  const updateSection = (idx, key, val) => {
    setValues((v) => ({
      ...v,
      termsSections: v.termsSections.map((s, i) => (i === idx ? { ...s, [key]: val } : s)),
    }))
    setFormError('')
  }

  const addSection = () => {
    setValues((v) => ({
      ...v,
      termsSections: [...v.termsSections, { heading: '', body: '' }],
    }))
  }

  const removeSection = (idx) => {
    setValues((v) => ({
      ...v,
      termsSections: v.termsSections.filter((_, i) => i !== idx),
    }))
  }

  const moveSection = (idx, dir) => {
    const next = idx + dir
    if (next < 0 || next >= values.termsSections.length) return
    setValues((v) => {
      const list = [...v.termsSections]
      ;[list[idx], list[next]] = [list[next], list[idx]]
      return { ...v, termsSections: list }
    })
  }

  const updateFaq = (idx, key, val) => {
    setValues((v) => ({
      ...v,
      faqs: v.faqs.map((f, i) => (i === idx ? { ...f, [key]: val } : f)),
    }))
    setFormError('')
  }

  const addFaq = () => {
    setValues((v) => ({
      ...v,
      faqs: [...v.faqs, { question: '', answer: '' }],
    }))
  }

  const removeFaq = (idx) => {
    setValues((v) => ({
      ...v,
      faqs: v.faqs.filter((_, i) => i !== idx),
    }))
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    if (!values.termsTitle.trim() || !values.privacyPolicy.trim()) {
      setFormError('Enter both the Terms title and Privacy Policy')
      return
    }
    if (values.termsSections.some((s) => !s.heading.trim() || !s.body.trim())) {
      setFormError('Fill in heading and text for every Terms section (or remove blank ones)')
      return
    }
    if (!values.supportTitle.trim() || !values.helplinePhone.trim() || !values.supportEmail.trim()) {
      setFormError('Support title, helpline phone and support email are required')
      return
    }
    if (values.faqs.some((f) => !f.question.trim() || !f.answer.trim())) {
      setFormError('Fill in question and answer for every FAQ (or remove blank ones)')
      return
    }
    onSave(values)
  }

  return (
    <form className="split content-editor" onSubmit={handleSubmit}>
      <div className="content-editor__main">
        {/* Support & Helpline Section */}
        <section className="card block form">
          <div>
            <h2>{isUser ? 'Customer Support & Helpline' : 'Driver Partner Support & Helpline'}</h2>
            <p className="hint">
              Shown in the {isUser ? 'Customer app (Account & Support screen)' : 'Driver app (My profile & Support screen)'}.
            </p>
          </div>

          <div className="offer-form-grid">
            <label className="field">
              Support desk title
              <input
                maxLength={120}
                required
                value={values.supportTitle}
                onChange={(e) => set('supportTitle', e.target.value)}
              />
            </label>
            <label className="field">
              Helpline phone number
              <input
                maxLength={30}
                required
                placeholder="+91 1800 120 4500"
                value={values.helplinePhone}
                onChange={(e) => set('helplinePhone', e.target.value)}
              />
            </label>
            <label className="field">
              WhatsApp number (optional)
              <input
                maxLength={30}
                placeholder="+91 98765 43210"
                value={values.whatsappNumber}
                onChange={(e) => set('whatsappNumber', e.target.value)}
              />
            </label>
            <label className="field">
              Support email
              <input
                type="email"
                maxLength={120}
                required
                value={values.supportEmail}
                onChange={(e) => set('supportEmail', e.target.value)}
              />
            </label>
            <label className="field">
              Operating hours
              <input
                maxLength={120}
                placeholder="Daily, 8:00 AM – 10:00 PM IST"
                value={values.supportHours}
                onChange={(e) => set('supportHours', e.target.value)}
              />
            </label>
            <label className="field">
              Office / hub address
              <input
                maxLength={240}
                value={values.officeAddress}
                onChange={(e) => set('officeAddress', e.target.value)}
              />
            </label>
          </div>

          <label className="field">
            Helpline &amp; escalation notice
            <textarea
              rows={2}
              maxLength={500}
              value={values.emergencyNote}
              onChange={(e) => set('emergencyNote', e.target.value)}
            />
          </label>

          <div className="card__head">
            <h3>Frequently Asked Questions ({values.faqs.length})</h3>
            <button type="button" className="button button--soft button--small" onClick={addFaq}>
              + Add FAQ
            </button>
          </div>
          <div className="content-list">
            {values.faqs.map((faq, idx) => (
              <div key={idx} className="content-item-box">
                <div className="card__head">
                  <strong>FAQ #{idx + 1}</strong>
                  <button
                    type="button"
                    className="button button--danger-outline button--small"
                    onClick={() => removeFaq(idx)}
                  >
                    Remove
                  </button>
                </div>
                <label className="field">
                  Question
                  <input
                    maxLength={200}
                    value={faq.question}
                    onChange={(e) => updateFaq(idx, 'question', e.target.value)}
                  />
                </label>
                <label className="field">
                  Answer
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={faq.answer}
                    onChange={(e) => updateFaq(idx, 'answer', e.target.value)}
                  />
                </label>
              </div>
            ))}
            {values.faqs.length === 0 && <p className="hint">No FAQs added yet.</p>}
          </div>
        </section>

        {/* Terms & Conditions + Privacy Policy */}
        <section className="card block form">
          <div className="card__head">
            <div>
              <h2>{isUser ? 'Customer Terms & Conditions' : 'Driver Terms & Conditions'}</h2>
              <p className="hint">
                {values.termsUpdatedAt
                  ? `Last updated ${shortDate(values.termsUpdatedAt)}`
                  : 'Shown on sign-in, sign-up and account screens.'}
              </p>
            </div>
            <button type="button" className="button button--soft button--small" onClick={addSection}>
              + Add section
            </button>
          </div>

          <label className="field">
            Document title
            <input
              maxLength={120}
              required
              value={values.termsTitle}
              onChange={(e) => set('termsTitle', e.target.value)}
            />
          </label>

          <div className="content-list">
            {values.termsSections.map((sec, idx) => (
              <div key={idx} className="content-item-box">
                <div className="card__head">
                  <strong>Section {idx + 1}</strong>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button button--outline button--small"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="button button--outline button--small"
                      disabled={idx === values.termsSections.length - 1}
                      onClick={() => moveSection(idx, 1)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="button button--danger-outline button--small"
                      onClick={() => removeSection(idx)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <label className="field">
                  Heading
                  <input
                    maxLength={100}
                    value={sec.heading}
                    onChange={(e) => updateSection(idx, 'heading', e.target.value)}
                  />
                </label>
                <label className="field">
                  Terms content
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={sec.body}
                    onChange={(e) => updateSection(idx, 'body', e.target.value)}
                  />
                </label>
              </div>
            ))}
          </div>

          <label className="field">
            Privacy Policy
            <textarea
              rows={4}
              maxLength={4000}
              required
              value={values.privacyPolicy}
              onChange={(e) => set('privacyPolicy', e.target.value)}
            />
          </label>
        </section>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <button type="submit" className="button button--blue" disabled={busy} style={{ alignSelf: 'flex-start' }}>
          {busy
            ? 'Saving…'
            : `Save ${isUser ? 'Customer' : 'Driver Partner'} Terms & Support`}
        </button>
      </div>

      {/* Live Preview Panel */}
      <aside className="card block offer-preview-panel">
        <h3>Live {isUser ? 'Customer' : 'Driver'} Preview</h3>
        <p className="hint" style={{ marginBottom: 14 }}>
          Changes only apply to the {isUser ? 'User App' : 'Driver App'}.
        </p>

        <div className="content-preview-card">
          <span className="badge badge--blue">{isUser ? 'User Helpline' : 'Driver Helpline'}</span>
          <strong style={{ display: 'block', marginTop: 8 }}>{values.supportTitle}</strong>
          <p className="hint">{values.supportHours}</p>
          <dl className="facts" style={{ marginTop: 10 }}>
            <div>
              <dt>Phone:</dt>
              <dd>{values.helplinePhone}</dd>
            </div>
            {values.whatsappNumber && (
              <div>
                <dt>WhatsApp:</dt>
                <dd>{values.whatsappNumber}</dd>
              </div>
            )}
            <div>
              <dt>Email:</dt>
              <dd>{values.supportEmail}</dd>
            </div>
          </dl>
          {values.emergencyNote && (
            <p className="hint" style={{ marginTop: 8 }}>
              {values.emergencyNote}
            </p>
          )}
        </div>

        <div className="content-preview-card" style={{ marginTop: 14 }}>
          <strong>{values.termsTitle}</strong>
          {values.termsSections.slice(0, 3).map((s, i) => (
            <div key={i} style={{ marginTop: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{s.heading || 'Untitled section'}</div>
              <p className="hint">{s.body}</p>
            </div>
          ))}
          {values.termsSections.length > 3 && (
            <p className="hint" style={{ marginTop: 8 }}>
              +{values.termsSections.length - 3} more sections
            </p>
          )}
        </div>
      </aside>
    </form>
  )
}
