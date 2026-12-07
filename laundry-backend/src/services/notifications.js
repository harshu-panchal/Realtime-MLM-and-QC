/**
 * Every automatic notification the laundry apps send, by type. Each type says
 * who receives it, which admin switch turns it off, what it says, and where a tap
 * opens: its deep link.
 *
 * A message carries in `data`:
 *   type        one of the TYPES below, e.g. "trip.driver_arrived"
 *   link        the deep link: a path in the receiving app
 *   orderCode   and, where there is one, jobId / broadcastId
 * Apps should route on `type` + ids and fall back to `link`.
 */
const { send } = require('./push');

// The paths each app serves. The driver and seller apps must handle the
// ":id" and ":code" forms; each falls back to its list if the item is gone.
const PATTERNS = {
  customerOrder: '/laundry/orders/:code',
  customerRefer: '/laundry/refer',
  customerWallet: '/laundry/wallet',
  driverJob: '/driver/jobs/:id',
  driverRequest: '/driver/requests/:id',
  sellerOrder: '/laundaryseller/orders/:code',
};

/** Fills a pattern's one parameter. */
const fill = (name) => (value) => PATTERNS[name].replace(/:(code|id)$/, () => encodeURIComponent(String(value)));
const LINKS = Object.fromEntries(Object.keys(PATTERNS).map((name) => [name, fill(name)]));

const order = (code) => `#${code}`;

/**
 * audience: the app (push token audience). setting: the autoNotifications switch,
 * or null for messages that are always sent. build: the text and the link.
 */
const TYPES = {
  // ---------------------------------------------------------------- customer
  'order.status': {
    audience: 'customer',
    setting: 'orderStatus',
    label: 'Order status changed',
    link: 'customerOrder',
    build: ({ code, status }) => ({ title: `Order ${order(code)}`, body: status, link: LINKS.customerOrder(code) }),
  },
  'trip.driver_on_the_way': {
    audience: 'customer',
    setting: 'tripUpdates',
    label: 'Driver on the way to the customer',
    link: 'customerOrder',
    build: ({ code, leg, driverName }) => ({
      title: leg === 'pickup' ? 'Driver on the way for pickup' : 'Your clothes are on the way',
      body: `${driverName || 'Your driver'} is heading to you · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'trip.driver_arrived': {
    audience: 'customer',
    setting: 'tripUpdates',
    label: 'Driver arrived at the customer',
    link: 'customerOrder',
    build: ({ code, leg, driverName }) => ({
      title: 'Your driver has arrived',
      body: `${driverName || 'Your driver'} is at your address. Keep your ${leg === 'pickup' ? 'pickup' : 'delivery'} OTP ready · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'referral.joined': {
    audience: 'customer',
    setting: 'referralJoined',
    label: 'Someone joined with the customer’s code',
    link: 'customerRefer',
    build: ({ name }) => ({ title: 'Referral joined', body: `${name} joined with your code`, link: LINKS.customerRefer() }),
  },
  'commission.credited': {
    audience: 'customer',
    setting: 'commissionCredited',
    label: 'Commission credited to the wallet',
    link: 'customerWallet',
    build: ({ amount }) => ({
      title: 'Commission credited',
      body: `₹${amount} was added to your wallet`,
      link: LINKS.customerWallet(),
    }),
  },

  // ---------------------------------------------------------------- driver
  'trip.offered': {
    audience: 'driver',
    setting: 'driverAssignment',
    label: 'Trip offered to a driver',
    link: 'driverJob',
    build: ({ jobId, leg, area, code }) => ({
      title: `New ${leg} request`,
      body: `${order(code)} · ${area}`,
      link: LINKS.driverJob(jobId),
    }),
  },
  'trip.request': {
    audience: 'driver',
    setting: 'driverAssignment',
    label: 'Zone broadcast: pickup open to nearby drivers',
    link: 'driverRequest',
    build: ({ broadcastId, code, zoneName }) => ({
      title: 'New pickup request',
      body: `${order(code)} · ${zoneName || 'Nearby'}`,
      link: LINKS.driverRequest(broadcastId),
    }),
  },
  'trip.cancelled': {
    audience: 'driver',
    setting: 'driverAssignment',
    label: 'Driver’s trip cancelled by someone else',
    link: 'driverJob',
    build: ({ jobId, leg, code }) => ({
      title: `${leg === 'pickup' ? 'Pickup' : 'Delivery'} cancelled`,
      body: `${order(code)} no longer needs you`,
      link: LINKS.driverJob(jobId),
    }),
  },

  // ---------------------------------------------------------------- seller
  'order.new': {
    audience: 'shop',
    setting: null,
    label: 'New booking at the shop',
    link: 'sellerOrder',
    build: ({ code }) => ({ title: 'New laundry order', body: order(code), link: LINKS.sellerOrder(code) }),
  },
  'order.cancelled': {
    audience: 'shop',
    setting: null,
    label: 'Booking cancelled',
    link: 'sellerOrder',
    build: ({ code }) => ({ title: 'Order cancelled', body: order(code), link: LINKS.sellerOrder(code) }),
  },
  'assignment.window_ended': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'Own-driver time ended without a driver',
    link: 'sellerOrder',
    build: ({ code }) => ({
      title: 'Your driver time has ended',
      body: `No own driver took ${order(code)}. You can now ask nearby drivers.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.driver_accepted': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'A driver accepted the pickup',
    link: 'sellerOrder',
    build: ({ code, driverName }) => ({
      title: 'Driver assigned',
      body: `${driverName || 'A driver'} accepted the pickup for ${order(code)}`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.driver_released': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'The driver gave the pickup back',
    link: 'sellerOrder',
    build: ({ code }) => ({
      title: 'Pickup needs a driver again',
      body: `The driver for ${order(code)} is no longer on it. Choose another driver.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.broadcast_failed': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'No nearby driver took the pickup',
    link: 'sellerOrder',
    build: ({ code }) => ({
      title: 'No driver took the pickup',
      body: `Nobody accepted ${order(code)}. Try again or use your own driver.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'trip.driver_heading_to_shop': {
    audience: 'shop',
    setting: 'tripUpdates',
    label: 'Driver on the way to the shop',
    link: 'sellerOrder',
    build: ({ code, leg, driverName }) => ({
      title: leg === 'pickup' ? 'Clothes on the way to you' : 'Driver coming to collect',
      body: `${driverName || 'The driver'} is heading to your shop · ${order(code)}`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'trip.driver_at_shop': {
    audience: 'shop',
    setting: 'tripUpdates',
    label: 'Driver arrived at the shop',
    link: 'sellerOrder',
    build: ({ code, leg, driverName }) => ({
      title: 'Driver at your shop',
      body:
        leg === 'pickup'
          ? `${driverName || 'The driver'} has the clothes for ${order(code)}. Confirm you received them.`
          : `${driverName || 'The driver'} is here to collect ${order(code)}. Confirm the hand-over.`,
      link: LINKS.sellerOrder(code),
    }),
  },
};

// FCM data values must be strings.
const asData = (fields) =>
  Object.fromEntries(
    Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => [key, String(value)]),
  );

/**
 * Sends one typed notification. `auto` is Settings.autoNotifications; a type
 * whose switch is off is not sent. Returns how many devices accepted it.
 */
async function notify(type, owners, params, auto = {}) {
  const spec = TYPES[type];
  if (!spec) throw new Error(`Unknown notification type ${type}`);
  if (spec.setting && auto[spec.setting] === false) return 0;
  const { title, body, link } = spec.build(params);
  return send(spec.audience, owners, {
    title,
    body,
    link,
    tag: params.tag,
    type,
    data: asData({ orderCode: params.code, jobId: params.jobId, broadcastId: params.broadcastId }),
  });
}

/** The catalog, for the admin screen and for app developers. */
const catalog = () =>
  Object.entries(TYPES).map(([type, { audience, setting, label, link }]) => ({
    type,
    audience,
    label,
    setting,
    link: PATTERNS[link],
  }));

module.exports = { TYPES, LINKS, PATTERNS, notify, catalog };
