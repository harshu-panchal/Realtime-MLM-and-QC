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
import { send } from './push.js';
import { AppNotification } from '../models/AppNotification.js';

const tripName = (leg) => (leg === 'delivery' ? 'return delivery' : 'pickup');
const legName = (leg) => (leg === 'pickup' ? 'pickup' : 'return');

// The paths each app serves. The driver and seller apps must handle the
// ":id" and ":code" forms; each falls back to its list if the item is gone.
const PATTERNS = {
  customerOrder: '/laundry/orders/:code',
  customerRefer: '/laundry/refer',
  customerWallet: '/laundry/wallet',
  driverJob: '/driver/jobs/:id',
  driverRequests: '/driver/requests',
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
  'order.accepted': {
    audience: 'customer',
    setting: 'orderStatus',
    label: 'The shop accepted the booking',
    link: 'customerOrder',
    build: ({ code, shopName }) => ({
      title: 'Booking accepted',
      body: `${shopName || 'The laundry shop'} confirmed your booking · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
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
  'trip.driver_assigned': {
    audience: 'customer',
    setting: 'driverAssignment',
    label: 'A driver accepted the pickup or return delivery',
    link: 'customerOrder',
    build: ({ code, leg, driverName }) => ({
      title: leg === 'delivery' ? 'Return driver assigned' : 'Pickup driver assigned',
      body: `${driverName || 'A driver'} will handle your ${tripName(leg)} · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.received_at_shop': {
    audience: 'customer',
    setting: 'orderStatus',
    label: 'The shop confirmed it received the clothes',
    link: 'customerOrder',
    build: ({ code }) => ({
      title: 'Clothes received at the shop',
      body: `The shop has your clothes for ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.dropoff_reminder': {
    audience: 'customer',
    setting: 'logisticsUpdates',
    label: 'Reminder to drop the clothes off at the shop',
    link: 'customerOrder',
    build: ({ code, slotLabel }) => ({
      title: 'Time to drop off your clothes',
      body: `Bring them to the shop${slotLabel ? ` between ${slotLabel}` : ''} and share your Receive OTP · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.dropoff_missed': {
    audience: 'customer',
    setting: 'logisticsUpdates',
    label: 'The customer did not drop the clothes off in time',
    link: 'customerOrder',
    build: ({ code }) => ({
      title: 'We missed you at the shop',
      body: `Your drop-off time for ${order(code)} has passed. Choose a new time or ask for a pickup.`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.collection_reminder': {
    audience: 'customer',
    setting: 'logisticsUpdates',
    label: 'Reminder to collect clothes that are ready',
    link: 'customerOrder',
    build: ({ code }) => ({
      title: 'Your clothes are waiting',
      body: `${order(code)} is ready at the shop. Share your Drop-off OTP when you pick it up.`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.uncollected': {
    audience: 'customer',
    setting: 'logisticsUpdates',
    label: 'Ready clothes not collected for a long time',
    link: 'customerOrder',
    build: ({ code }) => ({
      title: 'Please collect your clothes',
      body: `${order(code)} has been ready for a while. Collect it, or ask for delivery instead.`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.change_proposed': {
    audience: 'customer',
    setting: null,
    label: 'The shop asks to change the pickup or return',
    link: 'customerOrder',
    build: ({ code, leg, to }) => ({
      title: 'The shop asks to change your booking',
      body: `New ${legName(leg)}: ${to}. Approve or reject it · ${order(code)}`,
      link: LINKS.customerOrder(code),
    }),
  },
  'logistics.change_answered': {
    audience: 'customer',
    setting: null,
    label: 'The shop answered the customer’s change request',
    link: 'customerOrder',
    build: ({ code, approved, to }) => ({
      title: approved ? 'Change approved' : 'Change not approved',
      body: approved ? `Your booking now uses ${to} · ${order(code)}` : `The shop could not make this change · ${order(code)}`,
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
  'subscription.due': {
    audience: 'customer',
    setting: null,
    label: 'Weekly subscription payment is due',
    link: 'customerWallet',
    build: ({ amount }) => ({
      title: 'Weekly Subscription Due Reminder',
      body: `Your weekly subscription payment of ₹${amount} is due before Saturday 12:00 PM. Pay to keep enjoying uninterrupted service.`,
      link: LINKS.customerWallet(),
    }),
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
    label: 'Zone broadcast: a pickup or return delivery open to nearby drivers',
    link: 'driverRequest',
    build: ({ broadcastId, code, zoneName, leg }) => ({
      title: leg === 'delivery' ? 'New return delivery request' : 'New pickup request',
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
  'driver.invited': {
    audience: 'driver',
    setting: null,
    label: 'Shop invited the driver to join as their personal driver',
    link: 'driverRequests',
    build: ({ shopName }) => ({
      title: 'Shop driver invitation',
      body: `${shopName || 'A laundry shop'} invited you to work as their driver. Open Requests to accept.`,
      link: LINKS.driverRequests(),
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
    build: ({ code, leg }) => ({
      title: 'Your driver time has ended',
      body: `No own driver took the ${tripName(leg)} for ${order(code)}. You can now ask nearby drivers.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.driver_accepted': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'A driver accepted the pickup or return delivery',
    link: 'sellerOrder',
    build: ({ code, driverName, leg }) => ({
      title: 'Driver assigned',
      body: `${driverName || 'A driver'} accepted the ${tripName(leg)} for ${order(code)}`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.driver_released': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'The driver gave the trip back',
    link: 'sellerOrder',
    build: ({ code, leg }) => ({
      title: leg === 'delivery' ? 'Return delivery needs a driver again' : 'Pickup needs a driver again',
      body: `The driver for ${order(code)} is no longer on it. Choose another driver.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'assignment.broadcast_failed': {
    audience: 'shop',
    setting: 'driverAssignment',
    label: 'No nearby driver took the trip',
    link: 'sellerOrder',
    build: ({ code, leg }) => ({
      title: `No driver took the ${tripName(leg)}`,
      body: `Nobody accepted ${order(code)}. Try again or use your own driver.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'logistics.change_requested': {
    audience: 'shop',
    setting: null,
    label: 'A customer asks to change the pickup or return',
    link: 'sellerOrder',
    build: ({ code, leg, to }) => ({
      title: 'Change requested',
      body: `${order(code)}: the customer asks for ${legName(leg)} by ${to}. Approve or reject it.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'logistics.proposal_answered': {
    audience: 'shop',
    setting: null,
    label: 'The customer answered the shop’s change proposal',
    link: 'sellerOrder',
    build: ({ code, approved }) => ({
      title: approved ? 'Customer approved the change' : 'Customer rejected the change',
      body: order(code),
      link: LINKS.sellerOrder(code),
    }),
  },
  'logistics.changed': {
    audience: 'shop',
    setting: 'logisticsUpdates',
    label: 'A customer changed the pickup or return before the shop acted',
    link: 'sellerOrder',
    build: ({ code, leg, to }) => ({
      title: 'Booking changed',
      body: `${order(code)}: the ${legName(leg)} is now ${to}`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'logistics.dropoff_missed_shop': {
    audience: 'shop',
    setting: 'logisticsUpdates',
    label: 'A customer did not drop off in time',
    link: 'sellerOrder',
    build: ({ code }) => ({
      title: 'Drop-off missed',
      body: `The customer has not brought ${order(code)} in. You may wait, or reject the booking.`,
      link: LINKS.sellerOrder(code),
    }),
  },
  'logistics.uncollected_shop': {
    audience: 'shop',
    setting: 'logisticsUpdates',
    label: 'Ready clothes not collected for a long time',
    link: 'sellerOrder',
    build: ({ code }) => ({
      title: 'Order not collected',
      body: `${order(code)} is still waiting. You can offer delivery to the customer.`,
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
  // The in-app history, kept whether or not a device receives the push.
  const recipients = [].concat(owners ?? []).filter(Boolean);
  if (recipients.length) {
    await AppNotification.insertMany(
      recipients.map((owner) => ({ audience: spec.audience, owner, type, title, body, link, orderCode: params.code ?? '' })),
    ).catch((err) => console.warn('Notification history not saved:', err.message));
  }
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

export { TYPES, LINKS, PATTERNS, notify, catalog };
