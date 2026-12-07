/**
 * Sends notifications through Firebase Cloud Messaging, using the same Firebase
 * project as the main app. Without credentials nothing is sent.
 */
const fs = require('node:fs');
const { PushToken } = require('../models/PushToken');

const LINKS = { customer: '/laundry/orders', driver: '/driver/jobs', shop: '/laundaryseller' };
const BATCH = 500;
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'];

let messaging;

function firebaseMessaging() {
  if (messaging !== undefined) return messaging;
  messaging = null;
  const { FIREBASE_SERVICE_ACCOUNT: json, FIREBASE_SERVICE_ACCOUNT_FILE: file } = process.env;
  try {
    const raw = json || (file && fs.readFileSync(file, 'utf8'));
    if (!raw) {
      console.warn('Push notifications are off: set FIREBASE_SERVICE_ACCOUNT or FIREBASE_SERVICE_ACCOUNT_FILE.');
      return messaging;
    }
    const { initializeApp, cert } = require('firebase-admin/app');
    const account = JSON.parse(raw);
    account.private_key = account.private_key?.replace(/\\n/g, '\n');
    const app = initializeApp({ credential: cert(account) });
    messaging = require('firebase-admin/messaging').getMessaging(app);
  } catch (err) {
    console.warn('Push notifications are off:', err.message);
  }
  return messaging;
}

let transport = async (message) => firebaseMessaging()?.sendEachForMulticast(message);

/** Tests replace the sender. */
const setTransport = (next) => {
  transport = next;
};

const isConfigured = () => Boolean(firebaseMessaging());

/**
 * Notifies some people of one app. `owners` omitted means all of them. Returns
 * how many devices accepted it. A failure is logged, never thrown.
 */
async function send(audience, owners, { title, body, tag, link = LINKS[audience], type, data: extra = {} }) {
  try {
    const filter = owners ? { audience, owner: { $in: [].concat(owners) } } : { audience };
    const tokens = await PushToken.distinct('token', filter);
    let delivered = 0;
    for (let i = 0; i < tokens.length; i += BATCH) {
      const batch = tokens.slice(i, i + BATCH);
      const data = { ...extra, title, body, link, ...(type && { type }), ...(tag && { eventType: tag }) };
      const result = await transport({
        tokens: batch,
        notification: { title, body },
        data,
        android: { priority: 'high' },
        webpush: { headers: { Urgency: 'high' } },
      });
      if (!result) continue;
      delivered += result.successCount;
      const dead = batch.filter((_, n) => DEAD.includes(result.responses?.[n]?.error?.code));
      if (dead.length) await PushToken.deleteMany({ token: { $in: dead } });
    }
    return delivered;
  } catch (err) {
    console.error('Push failed:', err.message);
    return 0;
  }
}

module.exports = { send, setTransport, isConfigured };
