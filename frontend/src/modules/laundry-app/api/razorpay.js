const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js'

function load() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.onload = resolve
    script.onerror = () => {
      script.remove()
      reject(new Error('Could not open the payment page. Check your internet.'))
    }
    document.body.appendChild(script)
  })
}

/**
 * Opens Razorpay for a payment session. Resolves with what the server needs to
 * verify the payment, or null if the customer closed it without paying.
 */
export async function payWithRazorpay(session, customer) {
  await load()
  return new Promise((resolve) => {
    new window.Razorpay({
      key: session.keyId,
      order_id: session.gatewayOrderId,
      name: 'Realtime Laundry',
      prefill: { name: customer.name, contact: customer.phone },
      handler: (reply) => resolve({ gatewayPaymentId: reply.razorpay_payment_id, signature: reply.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open()
  })
}
