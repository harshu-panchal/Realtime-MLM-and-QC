/**
 * Card displaying a laundry shop's invitation to join as their personal driver.
 * Shown both on Jobs (even while awaiting approval or offline) and on Requests.
 */
export default function SellerInviteCard({ invite, busy, onAnswer }) {
  return (
    <section className="card req">
      <h2>{invite.shopName} invited you</h2>
      <p>Work as their driver. They can assign their pickups to you.</p>
      {invite.shopAddress && <p>{invite.shopAddress}</p>}
      <div className="req__actions">
        <button
          type="button"
          className="button button--outline"
          disabled={busy}
          onClick={() => onAnswer(invite, false)}
        >
          Decline
        </button>
        <button
          type="button"
          className="button button--primary"
          disabled={busy}
          onClick={() => onAnswer(invite, true)}
        >
          Accept
        </button>
      </div>
    </section>
  )
}
