import { useState } from 'react'
import { useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { copyText, dayOf, formatRupees, initials, shareInvite } from '../utils/utils.js'
import LoadState from '../components/LoadState.jsx'
import { useToast } from '../components/Toast.jsx'

export default function Refer() {
  const { customer } = useStore()
  const { data, error, reload } = useResource('/referrals')
  const showToast = useToast()
  const [level, setLevel] = useState(1)

  const copyCode = async () => {
    const copied = await copyText(customer.referralCode)
    showToast(copied ? 'Code copied' : 'Could not copy the code')
  }

  return (
    <main className="screen">
      <div className="screen__scroll">
        <h1 className="page-title">Refer & earn</h1>

        <section className="refer-card">
          <h2>Your referral code</h2>
          <div className="refer-card__code">
            <strong>{customer.referralCode}</strong>
            <button type="button" onClick={copyCode}>
              Copy
            </button>
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={() => shareInvite(customer.referralCode, showToast)}
          >
            Share invite link
          </button>
        </section>

        {!data ? (
          <LoadState error={error} onRetry={reload} />
        ) : (
          <Team data={data} level={level} onLevel={setLevel} />
        )}
      </div>
    </main>
  )
}

function Team({ data, level, onLevel }) {
  const at = (n) => data.team.filter((m) => m.level === n)
  const stats = [
    { label: 'Direct', value: at(1).length },
    { label: 'Whole team', value: data.team.length },
    { label: 'Total earned', value: formatRupees(data.totalEarned), earned: true },
  ]
  const members = at(level)

  return (
    <>
      <p className="eligibility">
        <strong>Sponsor</strong>
        <span>{data.sponsorName ?? 'You joined directly'}</span>
      </p>

      <dl className="team-stats">
        {stats.map((stat) => (
          <div key={stat.label} className={`card${stat.earned ? ' is-earned' : ''}`}>
            <dd>{stat.value}</dd>
            <dt>{stat.label}</dt>
          </div>
        ))}
      </dl>

      <div className="levels" role="group" aria-label="Team level">
        {Array.from({ length: data.levels }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            className="option"
            aria-pressed={level === n}
            onClick={() => onLevel(n)}
          >
            Level {n} ({at(n).length})
          </button>
        ))}
      </div>

      <ul className="card rows members" key={level}>
        {members.map((member) => (
          <li key={member.id}>
            <span className="avatar avatar--small">{initials(member.name)}</span>
            <div>
              <h3>{member.name}</h3>
              <p>
                Joined {dayOf(member.joinedAt)} · {member.hasOrder ? 'Active' : 'No order yet'}
              </p>
            </div>
            <strong>{formatRupees(member.earned)}</strong>
          </li>
        ))}
        {members.length === 0 && <li>Nobody at this level yet.</li>}
      </ul>
    </>
  )
}
