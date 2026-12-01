// A friend's invite code from "/laundry?ref=CODE", kept until the shop login is done.
const KEY = 'laundry_referral_code'

export function rememberReferralCode(search) {
  const code = new URLSearchParams(search).get('ref')?.trim().toUpperCase()
  if (!code || !/^[A-Z0-9]{3,20}$/.test(code)) return
  try {
    window.localStorage.setItem(KEY, code)
  } catch {
    // Storage can be blocked; the invite is then not recorded.
  }
}

export function savedReferralCode() {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function forgetReferralCode() {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Ignored, see above.
  }
}
