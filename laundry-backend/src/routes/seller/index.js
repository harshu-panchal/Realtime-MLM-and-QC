/** The laundry seller app's API: sign up, shop details, price list and orders. */
const crypto = require('node:crypto');
const express = require('express');
const { Shop, ShopSession, SHOP_DOCUMENTS, REQUIRED_DOCUMENTS } = require('../../models/Shop');
const { ShopPayout } = require('../../models/ShopPayout');
const { PRICING_MODELS, SERVICE_CATEGORIES } = require('../../models/Catalog');
const { Order, STAGE, STAGES } = require('../../models/Order');
const { setStage, cancelOrder, cancelJobs } = require('../../services/orders');
const { Job } = require('../../models/Job');
const { orderEarning, totals, owedOrders } = require('../../services/shopEarnings');
const { upload } = require('../../middleware/upload');
const { photoPath } = require('../../services/shops');
const { sendUpload } = require('../../utils/sendUpload');
const { requireId } = require('../../utils/query');
const { pushRouter } = require('../push');
const { saveFile, removeFile } = require('../../utils/files');
const { activeZones, zoneAt } = require('../../services/zones');
const { readPoint } = require('../../services/location');
const { sendOtp, verifyOtp, sha256 } = require('../../utils/otp');
const { HttpError, text, parsePhone, parseWholeNumber } = require('../../utils/http');

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CATEGORIES = 20;
const MAX_ITEMS = 100;

const router = express.Router();

async function view(shop) {
  const zone = zoneAt(await activeZones(), shop.location);
  return {
    id: shop.id,
    phone: shop.phone,
    ownerName: shop.ownerName,
    name: shop.name,
    address: shop.address,
    gstin: shop.gstin,
    location: shop.location ? { lat: shop.location.lat, lng: shop.location.lng } : null,
    zone: zone?.name ?? null,
    status: shop.status,
    note: shop.note,
    open: shop.open,
    photo: photoPath(shop),
    payTo: shop.payTo ? { method: shop.payTo.method, account: shop.payTo.account } : null,
    documents: Object.entries(SHOP_DOCUMENTS).map(([type, label]) => ({
      type,
      label,
      required: REQUIRED_DOCUMENTS.includes(type),
      uploadedAt: shop.documents?.[type]?.uploadedAt ?? null,
    })),
    categories: shop.categories.map((category) => ({
      id: category.id,
      name: category.name,
      type: category.type ?? '',
      days: category.days,
      items: category.items.map((item) => ({
        id: item.id,
        name: item.name,
        pricingModel: item.pricingModel,
        price: item.price,
        available: item.available,
      })),
    })),
  };
}

const payload = async (shop) => ({
  shop: await view(shop),
  pricingModels: PRICING_MODELS,
  serviceTypes: SERVICE_CATEGORIES,
});

const respond = async (res, shop, status = 200) => res.status(status).json(await payload(shop));

async function startSession(res, shop, status = 200) {
  const token = crypto.randomBytes(32).toString('base64url');
  await ShopSession.create({
    tokenHash: sha256(token),
    shop: shop._id,
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
  });
  res.status(status).json({ token, ...(await payload(shop)) });
}

const parseOtp = (value) => {
  const otp = text(value);
  if (!/^\d{4}$/.test(otp)) throw new HttpError(400, 'Enter the 4-digit OTP');
  return otp;
};

router.post('/auth/otp', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  res.json({ sent: true, ...(await sendOtp(phone)) });
});

router.post('/auth/login', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  await verifyOtp(phone, parseOtp(req.body?.otp));
  const shop = await Shop.findOne({ phone });
  if (!shop) throw new HttpError(404, 'This number is not registered. Register your shop.');
  await startSession(res, shop);
});

router.post('/auth/register', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const ownerName = text(req.body?.ownerName);
  if (ownerName.length < 2 || ownerName.length > 60) throw new HttpError(400, 'Enter your full name');
  await verifyOtp(phone, parseOtp(req.body?.otp));
  let shop;
  try {
    shop = await Shop.create({ phone, ownerName });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'This number is already registered. Log in instead.');
    throw err;
  }
  await startSession(res, shop, 201);
});

// Public, because customers see it and <img> tags cannot send a login.
router.get('/photos/:id', async (req, res) => {
  const shop = await Shop.findOne({ _id: requireId(req.params.id, 'Shop'), status: 'approved' });
  if (!shop?.photo) throw new HttpError(404, 'No photo');
  await sendUpload(res, shop.photo);
});

// Everything below is for a signed-in shop.
router.use(async (req, _res, next) => {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const session =
    token &&
    (await ShopSession.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).populate('shop'));
  if (!session?.shop) throw new HttpError(401, 'Log in to continue');
  req.shop = session.shop;
  req.session = session;
  next();
});

router.post('/auth/logout', async (req, res) => {
  await req.session.deleteOne();
  res.status(204).end();
});

router.use('/push', pushRouter('shop', (req) => req.shop._id));

router.get('/me', (req, res) => respond(res, req.shop));

/** Sends the shop for approval. Moving an approved shop sends it again. */
router.put('/me', async (req, res) => {
  const { shop } = req;
  if (shop.status === 'blocked') throw new HttpError(403, 'This shop is blocked. Contact support.');

  const ownerName = text(req.body?.ownerName) || shop.ownerName;
  if (ownerName.length < 2 || ownerName.length > 60) throw new HttpError(400, 'Enter your full name');
  const name = text(req.body?.name);
  const address = text(req.body?.address);
  const gstin = text(req.body?.gstin).toUpperCase();
  if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Enter the shop name');
  if (address.length < 5 || address.length > 200) throw new HttpError(400, 'Enter the shop address');
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw new HttpError(400, 'A GSTIN has 15 letters and numbers');
  const { lat, lng } = readPoint(req.body?.location);
  if (!zoneAt(await activeZones(), { lat, lng })) {
    throw new HttpError(409, 'We do not serve this area yet. Shops can register only inside a service zone.');
  }

  if (REQUIRED_DOCUMENTS.some((type) => !shop.documents?.[type]?.file)) {
    throw new HttpError(409, 'Upload the required documents first');
  }

  const moved = shop.location?.lat !== lat || shop.location?.lng !== lng;
  const renamed = shop.name !== name;
  shop.set({ ownerName, name, address, gstin, location: { lat, lng } });
  if (shop.status !== 'approved' || moved || renamed) {
    shop.set({ status: 'pending', note: '', submittedAt: new Date() });
  }
  await shop.save();
  await respond(res, shop);
});

/** A replaced document sends an approved shop for approval again. */
router.put('/me/documents/:type', upload.single('file'), async (req, res) => {
  const { shop } = req;
  const { type } = req.params;
  if (shop.status === 'blocked') throw new HttpError(403, 'This shop is blocked. Contact support.');
  if (!Object.hasOwn(SHOP_DOCUMENTS, type)) throw new HttpError(404, 'Not found');

  const previous = shop.documents?.[type]?.file;
  const file = await saveFile(req.file, `shops/${shop.id}`, { allowPdf: true });
  shop.set(`documents.${type}`, { file, uploadedAt: new Date() });
  if (shop.status === 'approved') shop.set({ status: 'pending', note: '', submittedAt: new Date() });
  await shop.save();
  await removeFile(previous);
  await respond(res, shop);
});

// A new picture needs no approval.
router.put('/me/photo', upload.single('file'), async (req, res) => {
  const { shop } = req;
  if (shop.status === 'blocked') throw new HttpError(403, 'This shop is blocked. Contact support.');
  const previous = shop.photo;
  shop.photo = await saveFile(req.file, `shops/${shop.id}`);
  await shop.save();
  await removeFile(previous);
  await respond(res, shop);
});

router.put('/me/payto', async (req, res) => {
  const method = text(req.body?.method);
  const account = text(req.body?.account);
  if (!['upi', 'bank'].includes(method)) throw new HttpError(400, 'Choose UPI or bank');
  if (account.length < 5 || account.length > 100) {
    throw new HttpError(400, method === 'upi' ? 'Enter your UPI ID' : 'Enter the account number and IFSC');
  }
  req.shop.payTo = { method, account };
  await req.shop.save();
  await respond(res, req.shop);
});

function requireApproved(req) {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
}

router.patch('/me/open', async (req, res) => {
  requireApproved(req);
  if (typeof req.body?.open !== 'boolean') throw new HttpError(400, 'Invalid request');
  req.shop.open = req.body.open;
  await req.shop.save();
  await respond(res, req.shop);
});

function readName(value, label, max) {
  const name = text(value);
  if (name.length < 2 || name.length > max) throw new HttpError(400, `Enter a ${label} name (2 to ${max} characters)`);
  return name;
}

const isTaken = (list, name, except) =>
  list.some((entry) => entry !== except && entry.name.toLowerCase() === name.toLowerCase());

function readType(value) {
  const type = text(value);
  if (!Object.hasOwn(SERVICE_CATEGORIES, type)) throw new HttpError(400, 'Choose a service type');
  return type;
}

const price = (value) => parseWholeNumber(value, { label: 'Price', min: 1, max: 100000 });

function findCategory(req) {
  requireApproved(req);
  const category = req.shop.categories.find((c) => c.id === req.params.category);
  if (!category) throw new HttpError(404, 'Category not found');
  return category;
}

function findItem(req) {
  const category = findCategory(req);
  const item = category.items.find((i) => i.id === req.params.item);
  if (!item) throw new HttpError(404, 'Item not found');
  return { category, item };
}

router.post('/categories', async (req, res) => {
  requireApproved(req);
  const { categories } = req.shop;
  const name = readName(req.body?.name, 'category', 40);
  if (categories.length >= MAX_CATEGORIES) throw new HttpError(409, `You can have up to ${MAX_CATEGORIES} categories`);
  if (isTaken(categories, name)) throw new HttpError(409, 'This category already exists');
  categories.push({ name, type: readType(req.body?.type), items: [] });
  await req.shop.save();
  await respond(res, req.shop, 201);
});

router.patch('/categories/:category', async (req, res) => {
  const category = findCategory(req);
  if (req.body?.type !== undefined) category.type = readType(req.body.type);
  if (req.body?.days !== undefined) {
    category.days = parseWholeNumber(req.body.days, { label: 'Delivery days', min: 1, max: 14 });
  }
  await req.shop.save();
  await respond(res, req.shop);
});

router.delete('/categories/:category', async (req, res) => {
  findCategory(req).deleteOne();
  await req.shop.save();
  await respond(res, req.shop);
});

router.post('/categories/:category/items', async (req, res) => {
  const { items } = findCategory(req);
  const name = readName(req.body?.name, 'item', 60);
  const pricingModel = text(req.body?.pricingModel);
  if (!Object.hasOwn(PRICING_MODELS, pricingModel)) throw new HttpError(400, 'Choose a pricing model');
  if (items.length >= MAX_ITEMS) throw new HttpError(409, `A category can have up to ${MAX_ITEMS} items`);
  if (isTaken(items, name)) throw new HttpError(409, 'This item already exists in the category');
  items.push({ name, pricingModel, price: price(req.body?.price) });
  await req.shop.save();
  await respond(res, req.shop, 201);
});

router.patch('/categories/:category/items/:item', async (req, res) => {
  const { item } = findItem(req);
  if (req.body?.price !== undefined) item.price = price(req.body.price);
  if (req.body?.available !== undefined) {
    if (typeof req.body.available !== 'boolean') throw new HttpError(400, 'Invalid request');
    item.available = req.body.available;
  }
  await req.shop.save();
  await respond(res, req.shop);
});

router.delete('/categories/:category/items/:item', async (req, res) => {
  findItem(req).item.deleteOne();
  await req.shop.save();
  await respond(res, req.shop);
});

// What a shop can do with a booking. `otp` steps need the customer's code.
const STEPS = {
  collect: { label: 'Picked up by us', otp: 'pickupOtp' },
  receive: { label: 'Confirm clothes received' },
  wash: { label: 'Start washing' },
  ready: { label: 'Mark ready for delivery' },
  handover: { label: 'Handed to delivery driver' },
  dispatch: { label: 'Out for delivery by us' },
  deliver: { label: 'Mark delivered', otp: 'deliveryOtp' },
};
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCK_MS = 15 * 60 * 1000;

/** The trips drivers have accepted for these orders, as "code:type". */
async function acceptedTrips(codes) {
  const jobs = await Job.find({ orderId: { $in: codes }, status: 'assigned' }).select('orderId type');
  return new Set(jobs.map((job) => `${job.orderId}:${job.type}`));
}

/** What the shop can do with an order now. A trip a driver accepted is theirs. */
function stepsFor(order, trips) {
  if (order.cancelled) return [];
  const driverHas = (type) => trips.has(`${order.code}:${type}`);
  switch (order.stage) {
    case STAGE.BOOKED:
    case STAGE.PICKUP_ASSIGNED:
      return driverHas('pickup') ? [] : ['collect'];
    case STAGE.PICKED_UP:
      return order.shopReceivedAt ? ['wash'] : ['receive'];
    case STAGE.PROCESSING:
      return ['ready'];
    case STAGE.READY:
    case STAGE.OUT_FOR_DELIVERY:
      if (order.shopDelivers) return ['deliver'];
      if (driverHas('delivery')) return order.shopHandedAt ? [] : ['handover'];
      return order.stage === STAGE.READY ? ['dispatch'] : [];
    default:
      return [];
  }
}

const canReject = (order) => !order.cancelled && order.stage < STAGE.PICKED_UP;

async function findShopOrder(req) {
  requireApproved(req);
  const order = await Order.findOne({ code: text(req.params.code), 'shop.id': req.shop._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

const stale = () => new HttpError(409, 'This order has changed. Refresh and try again.');

/** Counts the attempt first, so parallel guesses cannot get past the limit. */
async function checkOtp(order, field, otp) {
  const now = new Date();
  const counted = await Order.findOneAndUpdate(
    {
      _id: order._id,
      $and: [
        { $or: [{ shopOtpLockedUntil: null }, { shopOtpLockedUntil: { $lte: now } }] },
        { $or: [{ shopOtpAttempts: null }, { shopOtpAttempts: { $lt: MAX_OTP_ATTEMPTS } }] },
      ],
    },
    { $inc: { shopOtpAttempts: 1 } },
    { returnDocument: 'after' },
  );
  const locked = new HttpError(429, 'Too many wrong OTPs. Try again in 15 minutes.');
  if (!counted) throw locked;
  if (order[field] === otp) {
    await Order.updateOne({ _id: order._id }, { shopOtpAttempts: 0 });
    return;
  }
  if (counted.shopOtpAttempts >= MAX_OTP_ATTEMPTS) {
    await Order.updateOne(
      { _id: order._id },
      { shopOtpAttempts: 0, shopOtpLockedUntil: new Date(Date.now() + OTP_LOCK_MS) },
    );
    throw locked;
  }
  throw new HttpError(400, 'That OTP is not correct. Check with the customer.');
}

/** `step` is what the shop saw, so a stale tap changes nothing. */
router.post('/orders/:code/advance', async (req, res) => {
  const order = await findShopOrder(req);
  const step = text(req.body?.step);
  if (!stepsFor(order, await acceptedTrips([order.code])).includes(step)) throw stale();
  if (STEPS[step].otp) await checkOtp(order, STEPS[step].otp, text(req.body?.otp));

  // The shop is doing this trip, so any request still waiting on a driver ends.
  if (step === 'collect' || step === 'dispatch') order.driverName = req.shop.name;

  switch (step) {
    case 'collect':
      order.shopReceivedAt = new Date();
      await setStage(order, STAGE.PICKED_UP);
      break;
    case 'wash':
      await setStage(order, STAGE.PROCESSING);
      break;
    case 'ready':
      await setStage(order, STAGE.READY);
      break;
    case 'dispatch':
      await cancelJobs(order.code);
      order.driver = null;
      order.shopDelivers = true;
      order.stage = STAGE.OUT_FOR_DELIVERY;
      await order.save();
      break;
    case 'deliver':
      // Cash the shop takes at the door is already its money.
      if (order.payment.method === 'cod') order.shopCash = order.finalPayable ?? order.total;
      order.payment.paid = true;
      await setStage(order, STAGE.DELIVERED);
      break;
    default:
      await Order.updateOne(
        { _id: order._id },
        { [step === 'receive' ? 'shopReceivedAt' : 'shopHandedAt']: new Date() },
      );
  }
  res.status(204).end();
});

/** Turning an order down cancels it and returns anything paid, before pickup only. */
router.post('/orders/:code/reject', async (req, res) => {
  const order = await findShopOrder(req);
  const reason = text(req.body?.reason);
  if (reason.length < 3 || reason.length > 200) throw new HttpError(400, 'Enter a reason');
  if (!canReject(order)) throw stale();
  await cancelOrder(order);
  await Order.updateOne({ _id: order._id }, { cancelReason: reason });
  res.status(204).end();
});

router.get('/earnings', async (req, res) => {
  const [orders, payouts] = await Promise.all([
    owedOrders({ 'shop.id': req.shop._id }),
    ShopPayout.find({ shop: req.shop._id }).sort({ at: -1 }).limit(50),
  ]);
  res.json({
    owed: totals(orders),
    orders: orders.slice(0, 100).map((order) => ({ code: order.code, ...orderEarning(order) })),
    payouts: payouts.map((p) => ({ id: p.id, orders: p.orders, amount: p.amount, reference: p.reference, at: p.at })),
  });
});

/** Orders booked from this shop. The hand-over codes stay private. */
router.get('/orders', async (req, res) => {
  const orders = await Order.find({ 'shop.id': req.shop._id }).sort({ placedAt: -1 }).limit(100);
  const trips = await acceptedTrips(orders.map((o) => o.code));
  res.json({
    orders: orders.map((order) => ({
      code: order.code,
      status: order.cancelled ? 'Cancelled' : STAGES[order.stage],
      stage: order.stage,
      actions: stepsFor(order, trips).map((step) => ({
        step,
        label: STEPS[step].label,
        needsOtp: Boolean(STEPS[step].otp),
      })),
      // Needed to collect or deliver, and only while the order is open.
      ...(!order.cancelled &&
        order.stage < STAGE.DELIVERED && { phone: order.phone, address: order.address }),
      cashToCollect: order.payment.method === 'cod' ? (order.finalPayable ?? order.total) : 0,
      canReject: canReject(order),
      received: Boolean(order.shopReceivedAt),
      customerName: order.customerName,
      items: order.items.map(({ name, qty, unit }) => ({ name, qty, unit })),
      subtotal: order.subtotal,
      pickupDay: order.pickupDay,
      deliveryDay: order.deliveryDay,
      instructions: order.instructions,
      placedAt: order.placedAt,
    })),
  });
});

module.exports = router;
