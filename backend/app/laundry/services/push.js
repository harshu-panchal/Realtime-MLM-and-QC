/**
 * Sends notifications through Firebase Cloud Messaging, using the same Firebase
 * project as the main app. Without credentials nothing is sent.
 */
import { getMessaging } from 'firebase-admin/messaging';
import { PushToken } from '../models/PushToken.js';

const LINKS = { customer: '/laundry/orders', driver: '/driver/jobs', shop: '/laundaryseller' };
const BATCH = 500;
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'];

let messaging;

/**
 * The main app's Firebase project (app/config/firebaseAdmin.js), shared by laundry.
 * Loaded on first use: that module reads backend/.env, which tests must not see.
 */
async function firebaseMessaging() {
  if (messaging !== undefined) return messaging;
  messaging = null;
  try {
    const { getFirebaseAdminApp } = await import('../../config/firebaseAdmin.js');
    const app = getFirebaseAdminApp();
    if (!app) {
      console.warn('Laundry push notifications are off: Firebase is not configured.');
      return messaging;
    }
    messaging = getMessaging(app);
  } catch (err) {
    console.warn('Laundry push notifications are off:', err.message);
  }
  return messaging;
}

let transport = async (message) => (await firebaseMessaging())?.sendEachForMulticast(message);

/** Tests replace the sender. */
const setTransport = (next) => {
  transport = next;
};

const isConfigured = async () => Boolean(await firebaseMessaging());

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

export { send, setTransport, isConfigured };
