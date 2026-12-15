/** The laundry seller app's API: sign up, shop details, price list and orders. */
import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { Shop, ShopSession, SHOP_DOCUMENTS, REQUIRED_DOCUMENTS } from '../../models/Shop.js';
import { Category } from '../../models/Category.js';
import { Subcategory } from '../../models/Subcategory.js';
import { SellerService, SERVICE_STATUSES } from '../../models/SellerService.js';
import { ShopPayout } from '../../models/ShopPayout.js';
import { ShopPayoutRequest } from '../../models/ShopPayoutRequest.js';
import { PRICING_MODELS, SERVICE_CATEGORIES } from '../../models/Catalog.js';
import { Order, STAGE, STAGES } from '../../models/Order.js';
import { setStage, cancelOrder, cancelJobs } from '../../services/orders.js';
import * as logistics from '../../services/logistics.js';
import { cancelFor } from '../../services/assignment.js';
import * as __broadcast from '../../services/broadcast.js';
import * as trips from '../../services/trips.js';
import { Job } from '../../models/Job.js';
import { ZoneBroadcast } from '../../models/ZoneBroadcast.js';
import { orderEarning, totals, owedOrders, outstandingCommission, payShop, requestShopPayout, lifetimeTotals } from '../../services/shopEarnings.js';
import { owedByShop, confirmCollection } from '../../services/sellerDriverPayout.js';
import { getSettings } from '../../models/Settings.js';
import * as razorpay from '../../services/razorpay.js';
import { upload } from '../../middleware/upload.js';
import { photoPath } from '../../services/shops.js';
import { sendUpload } from '../../utils/sendUpload.js';
import { requireId } from '../../utils/query.js';
import { pushRouter } from '../push.js';
import { saveFile, removeFile } from '../../utils/files.js';
import { activeZones, zoneAt } from '../../services/zones.js';
import { readPoint } from '../../services/location.js';
import { sendOtp, verifyOtp, sha256 } from '../../utils/otp.js';
import { HttpError, text, parsePhone, parseWholeNumber } from '../../utils/http.js';
import __drivers from './drivers.js';
import * as __assignment from './assignment.js';
import __logistics from './logistics.js';
import __changes from './changes.js';
import * as __notificationsInbox from '../notificationsInbox.js';
import * as __assignment_ from '../../services/assignment.js';
import * as __logisticsChanges from '../../services/logisticsChanges.js';

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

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
    commissionHold: Boolean(shop.commissionHold),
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
router.use('/drivers', __drivers);
router.use('/orders/:code/assignment', __assignment.makeRouter('pickup'));
router.use('/orders/:code/return-assignment', __assignment.makeRouter('delivery'));

/** Assigns one of my drivers to many bookings' pickup or return at once, routed out from the shop. */
router.post('/orders/assignment/bulk-personal', async (req, res) => {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
  const codes = Array.isArray(req.body?.codes) ? req.body.codes.map((c) => text(c)).filter(Boolean) : [];
  const leg = req.body?.leg === 'delivery' ? 'delivery' : 'pickup';
  const result = await __assignment_.bulkAssignPersonal(req.shop, codes, text(req.body?.linkId), leg);
  res.json(result);
});
/** Asks zone drivers for many bookings' pickup or return at once, one broadcast per booking. */
router.post('/orders/assignment/bulk-broadcast', async (req, res) => {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
  const codes = Array.isArray(req.body?.codes) ? req.body.codes.map((c) => text(c)).filter(Boolean) : [];
  const leg = req.body?.leg === 'delivery' ? 'delivery' : 'pickup';
  const result = await __broadcast.bulkBroadcast(req.shop, codes, leg);
  res.json(result);
});
router.use('/logistics', __logistics);
router.use('/orders/:code/changes', __changes);
router.use('/notifications', __notificationsInbox.inboxRouter('shop', (req) => req.shop._id));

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

function readType(value) {
  const type = text(value);
  if (!Object.hasOwn(SERVICE_CATEGORIES, type)) throw new HttpError(400, 'Choose a service type');
  return type;
}

const price = (value) => parseWholeNumber(value, { label: 'Price', min: 1, max: 100000 });

function parseServicePrice(value) {
  const raw = text(value);
  const num = Number(raw);
  if (!raw || !Number.isFinite(num) || num <= 0 || num > 100000) {
    throw new HttpError(400, 'Price must be greater than zero (up to ₹1,00,000)');
  }
  return Math.round(num * 100) / 100;
}

function parseItemName(value) {
  const itemName = text(value);
  if (itemName.length < 2 || itemName.length > 80) {
    throw new HttpError(400, 'Item name must be between 2 and 80 characters');
  }
  return itemName;
}

function serviceToClient(svc) {
  const cat = svc.categoryId && typeof svc.categoryId === 'object' && svc.categoryId._id ? svc.categoryId : null;
  const sub = svc.subcategoryId && typeof svc.subcategoryId === 'object' && svc.subcategoryId._id ? svc.subcategoryId : null;
  return {
    id: String(svc._id),
    sellerId: String(svc.sellerId),
    categoryId: cat ? String(cat._id) : String(svc.categoryId),
    categoryName: cat?.name ?? '',
    categorySlug: cat?.slug ?? '',
    categoryStatus: cat?.status ?? '',
    categoryImageUrl: cat?.image ? `/api/categories/${cat._id}/image?v=${cat.image.split('/').pop()}` : '',
    subcategoryId: sub ? String(sub._id) : String(svc.subcategoryId),
    subcategoryName: sub?.name ?? '',
    subcategorySlug: sub?.slug ?? '',
    subcategoryStatus: sub?.status ?? '',
    subcategoryImageUrl: sub?.image ? `/api/subcategories/${sub._id}/image?v=${sub.image.split('/').pop()}` : '',
    itemName: svc.itemName,
    price: svc.price,
    status: svc.status,
    createdAt: svc.createdAt,
    updatedAt: svc.updatedAt,
  };
}

async function listSellerServices(shopId) {
  const rows = await SellerService.find({ sellerId: shopId })
    .populate('categoryId', 'name slug status image displayOrder')
    .populate('subcategoryId', 'name slug status image displayOrder')
    .sort({ createdAt: -1 });
  return rows.map(serviceToClient);
}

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

router.get('/categories', async (_req, res) => {
  const categories = await Category.find({ status: 'active' }).sort({ displayOrder: 1, name: 1 });
  res.json({
    categories: categories.map((cat) => ({
      id: String(cat._id),
      name: cat.name,
      slug: cat.slug,
      description: cat.description || '',
      imageUrl: cat.image ? `/api/categories/${cat._id}/image?v=${cat.image.split('/').pop()}` : '',
      displayOrder: cat.displayOrder ?? 0,
      status: cat.status,
    })),
  });
});

router.get('/subcategories/:categoryId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.categoryId)) {
    throw new HttpError(404, 'Category not found');
  }
  const category = await Category.findById(req.params.categoryId);
  if (!category) throw new HttpError(404, 'Category not found');

  // If parent category is deactivated, none of its subcategories are available to sellers.
  if (category.status !== 'active') {
    return res.json({ subcategories: [], categoryActive: false });
  }

  const subcategories = await Subcategory.find({ categoryId: category._id, status: 'active' }).sort({
    displayOrder: 1,
    name: 1,
  });
  return res.json({
    categoryActive: true,
    subcategories: subcategories.map((sub) => ({
      id: String(sub._id),
      categoryId: String(sub.categoryId),
      name: sub.name,
      slug: sub.slug,
      description: sub.description || '',
      imageUrl: sub.image ? `/api/subcategories/${sub._id}/image?v=${sub.image.split('/').pop()}` : '',
      displayOrder: sub.displayOrder ?? 0,
      status: sub.status,
    })),
  });
});

router.post('/categories', async () => {
  throw new HttpError(403, 'Sellers cannot create categories. Select a category created by admin.');
});

router.post('/subcategories', async () => {
  throw new HttpError(403, 'Sellers cannot create subcategories. Select a subcategory created by admin.');
});

router.get('/services', async (req, res) => {
  requireApproved(req);
  const services = await listSellerServices(req.shop._id);
  res.json({
    services,
    legacyCategories: req.shop.categories.map((category) => ({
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
  });
});

router.post('/services', async (req, res) => {
  requireApproved(req);
  const rawCategoryId = text(req.body?.categoryId);
  const rawSubcategoryId = text(req.body?.subcategoryId);
  if (!mongoose.isValidObjectId(rawCategoryId)) throw new HttpError(400, 'Select a valid category');
  if (!mongoose.isValidObjectId(rawSubcategoryId)) throw new HttpError(400, 'Select a valid subcategory');

  const [category, subcategory] = await Promise.all([
    Category.findById(rawCategoryId),
    Subcategory.findById(rawSubcategoryId),
  ]);

  if (!category || category.status !== 'active') {
    throw new HttpError(400, 'Selected category does not exist or is inactive');
  }
  if (!subcategory || subcategory.status !== 'active') {
    throw new HttpError(400, 'Selected subcategory does not exist or is inactive');
  }
  if (String(subcategory.categoryId) !== String(category._id)) {
    throw new HttpError(400, 'Selected subcategory does not belong to the chosen category');
  }

  const itemName = parseItemName(req.body?.itemName);
  const servicePrice = parseServicePrice(req.body?.price);
  const itemNameLower = itemName.toLowerCase();

  const duplicate = await SellerService.findOne({
    sellerId: req.shop._id,
    categoryId: category._id,
    subcategoryId: subcategory._id,
    itemNameLower,
  }).lean();
  if (duplicate) {
    throw new HttpError(409, 'This item already exists under the selected category and subcategory');
  }

  const created = await SellerService.create({
    sellerId: req.shop._id,
    categoryId: category._id,
    subcategoryId: subcategory._id,
    itemName,
    price: servicePrice,
    status: 'active',
  });
  await created.populate([
    { path: 'categoryId', select: 'name slug status image displayOrder' },
    { path: 'subcategoryId', select: 'name slug status image displayOrder' },
  ]);

  const services = await listSellerServices(req.shop._id);
  res.status(201).json({ service: serviceToClient(created), services });
});

router.put('/services/:id', async (req, res) => {
  requireApproved(req);
  const serviceId = requireId(req.params.id, 'Service');
  const existing = await SellerService.findById(serviceId);
  if (!existing) throw new HttpError(404, 'Service not found');
  if (String(existing.sellerId) !== String(req.shop._id)) {
    throw new HttpError(403, 'You can only manage your own services');
  }

  const rawCategoryId = req.body?.categoryId !== undefined ? text(req.body.categoryId) : String(existing.categoryId);
  const rawSubcategoryId =
    req.body?.subcategoryId !== undefined ? text(req.body.subcategoryId) : String(existing.subcategoryId);

  if (!mongoose.isValidObjectId(rawCategoryId)) throw new HttpError(400, 'Select a valid category');
  if (!mongoose.isValidObjectId(rawSubcategoryId)) throw new HttpError(400, 'Select a valid subcategory');

  const categoryChanged = String(rawCategoryId) !== String(existing.categoryId);
  const subcategoryChanged = String(rawSubcategoryId) !== String(existing.subcategoryId);

  const [category, subcategory] = await Promise.all([
    Category.findById(rawCategoryId),
    Subcategory.findById(rawSubcategoryId),
  ]);
  if (!category) throw new HttpError(400, 'Selected category does not exist');
  if (!subcategory) throw new HttpError(400, 'Selected subcategory does not exist');
  if (String(subcategory.categoryId) !== String(category._id)) {
    throw new HttpError(400, 'Selected subcategory does not belong to the chosen category');
  }

  // Allow keeping a historical deactivated mapping when only editing item name/price/status,
  // but reject any new/changed assignment to an inactive category or subcategory.
  if (categoryChanged && category.status !== 'active') {
    throw new HttpError(400, 'Cannot assign a deactivated category');
  }
  if ((categoryChanged || subcategoryChanged) && (category.status !== 'active' || subcategory.status !== 'active')) {
    throw new HttpError(400, 'Cannot assign an inactive category or subcategory');
  }

  const itemName = req.body?.itemName !== undefined ? parseItemName(req.body.itemName) : existing.itemName;
  const servicePrice = req.body?.price !== undefined ? parseServicePrice(req.body.price) : existing.price;
  const nextStatus = req.body?.status !== undefined ? text(req.body.status) : existing.status;
  if (!SERVICE_STATUSES.includes(nextStatus)) {
    throw new HttpError(400, 'Status must be active or inactive');
  }

  const duplicate = await SellerService.findOne({
    _id: { $ne: existing._id },
    sellerId: req.shop._id,
    categoryId: category._id,
    subcategoryId: subcategory._id,
    itemNameLower: itemName.toLowerCase(),
  }).lean();
  if (duplicate) {
    throw new HttpError(409, 'This item already exists under the selected category and subcategory');
  }

  existing.set({
    categoryId: category._id,
    subcategoryId: subcategory._id,
    itemName,
    price: servicePrice,
    status: nextStatus,
  });
  await existing.save();
  await existing.populate([
    { path: 'categoryId', select: 'name slug status image displayOrder' },
    { path: 'subcategoryId', select: 'name slug status image displayOrder' },
  ]);

  const services = await listSellerServices(req.shop._id);
  res.json({ service: serviceToClient(existing), services });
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

router.post('/categories/:category/items', async () => {
  throw new HttpError(403, 'Add services by selecting an existing admin category and subcategory.');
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

// What a shop can do with a booking. `otp` steps need the customer's code;
// `pieces` steps ask for the number of pieces counted at the hand-over.
const STEPS = {
  accept: { label: 'Confirm booking' },
  dropoff: { label: 'Receive clothes (Enter OTP)', otp: 'pickupOtp', pieces: true },
  collect: { label: 'Picked up by us', otp: 'pickupOtp' },
  receive: { label: 'Confirm clothes received', pieces: true },
  wash: { label: 'Laundry processing' },
  quality: { label: 'Quality check done' },
  ready: { label: 'Ready for delivery' },
  readyCollect: { label: 'Ready for collection' },
  handback: { label: 'Hand over to customer', otp: 'deliveryOtp' },
  handover: { label: 'Handed to delivery driver' },
  dispatch: { label: 'Out for delivery by us' },
  cancelDispatch: { label: 'Send back to driver' },
  deliver: { label: 'Mark delivered', otp: 'deliveryOtp' },
  complete: { label: 'Mark as completed' },
};
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCK_MS = 15 * 60 * 1000;

/** The trips drivers have accepted for these orders, as "code:type". */
async function acceptedTrips(codes) {
  const jobs = await Job.find({ orderId: { $in: codes }, status: 'assigned' }).select('orderId type');
  return new Set(jobs.map((job) => `${job.orderId}:${job.type}`));
}

/** Trips currently offered to a driver or actively broadcasting, as "code:type". */
async function pendingDriverSearches(codes) {
  const [jobs, broadcasts] = await Promise.all([
    Job.find({ orderId: { $in: codes }, status: 'offered' }).select('orderId type'),
    ZoneBroadcast.find({ orderCode: { $in: codes }, status: 'active' }).select('orderCode tripType'),
  ]);
  return new Set([
    ...jobs.map((job) => `${job.orderId}:${job.type}`),
    ...broadcasts.map((b) => `${b.orderCode}:${b.tripType ?? 'pickup'}`),
  ]);
}

/**
 * What the shop can do with an order now. A trip a driver accepted is theirs,
 * and a leg the customer does themselves has its own hand-over at the counter.
 */
function stepsFor(order, trips, pending = new Set()) {
  if (order.cancelled) return [];
  const driverHas = (type) => trips.has(`${order.code}:${type}`);
  const searchOpen = (type) => pending.has(`${order.code}:${type}`);
  const { pickup, ret, legacy } = logistics.methodsOf(order);
  const accept = !legacy && !order.sellerAcceptedAt && order.stage === STAGE.BOOKED ? ['accept'] : [];
  switch (order.stage) {
    case STAGE.BOOKED:
    case STAGE.PICKUP_ASSIGNED:
      if (pickup === logistics.PICKUP.SELF) return [...accept, 'dropoff'];
      return [...accept, ...(driverHas('pickup') ? [] : ['collect'])];
    case STAGE.PICKED_UP:
      return order.shopReceivedAt ? ['wash'] : ['receive'];
    case STAGE.PROCESSING: {
      const ready = ret === logistics.RETURN.SELF ? 'readyCollect' : 'ready';
      return legacy || order.qualityCheckedAt ? [ready] : ['quality', ready];
    }
    case STAGE.READY:
    case STAGE.OUT_FOR_DELIVERY: {
      if (order.returnDetails?.choicePending) return [];
      if (ret === logistics.RETURN.SELF) return order.stage === STAGE.READY ? ['handback'] : [];
      if (order.shopDelivers) {
        return order.returnDetails?.handoverAt ? [] : ['deliver', 'cancelDispatch'];
      }
      if (driverHas('delivery')) return order.shopHandedAt ? [] : ['handover'];
      const driverAsked =
        searchOpen('delivery') ||
        ['PERSONAL_WINDOW', 'PERSONAL_ASSIGNED', 'BROADCASTING'].includes(order.returnAssignment?.state);
      return order.stage === STAGE.READY && !driverAsked ? ['dispatch'] : [];
    }
    case STAGE.DELIVERED:
      return !legacy && !order.returnDetails?.customerConfirmedAt ? ['complete'] : [];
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
  if (!counted) {
    const latest = await Order.findById(order._id).select('shopOtpLockedUntil');
    const ms = latest?.shopOtpLockedUntil ? latest.shopOtpLockedUntil.getTime() - now.getTime() : 0;
    if (ms > 0) {
      const minutes = Math.max(1, Math.ceil(ms / 60000));
      throw new HttpError(429, `Too many wrong OTPs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    }
    throw new HttpError(409, 'Could not verify the OTP right now. Please try again.');
  }
  if (order[field] === otp) {
    await Order.updateOne({ _id: order._id }, { shopOtpAttempts: 0 });
    return;
  }
  if (counted.shopOtpAttempts >= MAX_OTP_ATTEMPTS) {
    await Order.updateOne(
      { _id: order._id },
      { shopOtpAttempts: 0, shopOtpLockedUntil: new Date(Date.now() + OTP_LOCK_MS) },
    );
    throw new HttpError(429, 'Too many wrong OTPs. Try again in 15 minutes.');
  }
  throw new HttpError(400, 'That OTP is not correct. Check with the customer.');
}

/** Pieces counted at a hand-over: required for a drop-off, optional on receipt from a driver. */
function readPieces(body, required) {
  if (!required && (body?.pieces === undefined || body?.pieces === '' || body?.pieces === null)) return null;
  return parseWholeNumber(body?.pieces, { label: 'Pieces', min: 1, max: 500 });
}

/**
 * Claims a hand-over so it is recorded once. Two taps, or two staff on two
 * phones, cannot both confirm it: the second finds it already claimed.
 */
async function claimHandover(order, filter, update) {
  const claimed = await Order.findOneAndUpdate({ _id: order._id, cancelled: false, ...filter }, update, {
    returnDocument: 'after',
  });
  if (!claimed) throw new HttpError(409, 'This hand-over is already confirmed. Refresh the order.');
  return claimed;
}

/** `step` is what the shop saw, so a stale tap changes nothing. */
router.post('/orders/:code/advance', async (req, res) => {
  let order = await findShopOrder(req);
  const step = text(req.body?.step);
  const [accepted, pending] = await Promise.all([acceptedTrips([order.code]), pendingDriverSearches([order.code])]);
  const allowed = stepsFor(order, accepted, pending);
  if (
    step === 'dispatch' &&
    !allowed.includes('dispatch') &&
    order.stage === STAGE.READY &&
    !order.shopDelivers &&
    !accepted.has(`${order.code}:delivery`)
  ) {
    throw new HttpError(
      409,
      'A delivery driver request is already pending. Wait for the driver or cancel the search first.',
    );
  }
  if (!allowed.includes(step)) throw stale();
  // Outstanding commission at or above the admin's threshold: the booking still
  // reaches the shop, but it cannot be accepted until that is paid down.
  if (step === 'accept' && req.shop.commissionHold) {
    throw new HttpError(403, 'Please pay the admin to accept this booking.');
  }
  // Checked before the OTP, so a typo does not use up an attempt.
  const pieces = STEPS[step].pieces ? readPieces(req.body, step === 'dropoff') : null;
  if (STEPS[step].otp) await checkOtp(order, STEPS[step].otp, text(req.body?.otp));

  // Whatever the step, the shop has now acted on the booking.
  if (!order.sellerAcceptedAt) {
    await Order.updateOne({ _id: order._id, sellerAcceptedAt: null }, { sellerAcceptedAt: new Date() });
    order.sellerAcceptedAt = new Date();
  }

  // The shop is doing this trip, so any request still waiting on a driver ends.
  if (step === 'collect' || step === 'dispatch') order.driverName = req.shop.name;
  const now = new Date();

  switch (step) {
    case 'accept':
      break;
    case 'dropoff':
      order = await claimHandover(
        order,
        { stage: STAGE.BOOKED, shopReceivedAt: null },
        {
          shopReceivedAt: now,
          pieces,
          'pickupDetails.handoverAt': now,
          'pickupDetails.handoverBy': 'customer',
          'pickupDetails.countedPieces': pieces,
          'pickupDetails.sellerConfirmedAt': now,
          'pickupDetails.note': text(req.body?.note).slice(0, 200),
        },
      );
      await setStage(order, STAGE.PICKED_UP);
      break;
    case 'quality':
      await claimHandover(order, { stage: STAGE.PROCESSING, qualityCheckedAt: null }, { qualityCheckedAt: now });
      break;
    case 'readyCollect':
      await setStage(order, STAGE.READY);
      break;
    case 'handback': {
      order = await claimHandover(
        order,
        { stage: STAGE.READY, 'returnDetails.handoverAt': null },
        { 'returnDetails.handoverAt': now, 'returnDetails.handoverBy': 'seller', 'returnDetails.sellerConfirmedAt': now },
      );
      // Cash taken at the counter is already the shop's money.
      const cash = logistics.cashDue(order);
      if (cash > 0) order.shopCash = cash;
      order.payment.paid = true;
      await setStage(order, STAGE.DELIVERED);
      break;
    }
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
      await cancelJobs(order.code, { type: 'delivery' }, { actor: 'seller', actorId: req.shop._id, note: 'The shop is delivering' });
      // The shop delivers itself, so it is no longer looking for a return driver.
      await cancelFor(order.code, 'delivery');
      order.returnAssignment = undefined;
      order.driver = null;
      order.shopDelivers = true;
      order.stage = STAGE.OUT_FOR_DELIVERY;
      await order.save();
      break;
    case 'cancelDispatch': {
      order.shopDelivers = false;
      order.driver = null;
      order.driverName = '';
      order.stage = STAGE.READY;
      if (order.shop?.id && logistics.methodsOf(order).ret === logistics.RETURN.SELLER) {
        order.returnAssignment = {
          state: 'AWAITING_ESTIMATE',
          broadcastCount: order.returnAssignment?.broadcastCount ?? 0,
        };
      }
      await order.save();
      await __assignment_.logEvent(order.code, 'reopened', {
        actorType: 'seller',
        actorId: req.shop._id,
        leg: 'delivery',
        note: 'Returned to driver delivery',
      });
      break;
    }
    case 'deliver': {
      // Cash the shop takes at the door is already its money.
      const cash = logistics.cashDue(order);
      if (cash > 0) order.shopCash = cash;
      order.payment.paid = true;
      order.set('returnDetails.handoverAt', now);
      order.set('returnDetails.handoverBy', 'seller');
      await setStage(order, STAGE.DELIVERED);
      break;
    }
    case 'complete':
      await claimHandover(
        order,
        { stage: STAGE.DELIVERED, 'returnDetails.customerConfirmedAt': null },
        { 'returnDetails.customerConfirmedAt': now },
      );
      break;
    default: {
      const receive = step === 'receive';
      await claimHandover(
        order,
        receive ? { shopReceivedAt: null } : { shopHandedAt: null },
        receive
          ? {
              shopReceivedAt: now,
              'pickupDetails.sellerConfirmedAt': now,
              ...(pieces && { 'pickupDetails.countedPieces': pieces, pieces }),
            }
          : { shopHandedAt: now },
      );
      // The shop's word moves the driver's trip on: clothes in, or clothes out.
      const by = { actor: 'seller', actorId: req.shop._id };
      if (receive) {
        await __assignment_.logEvent(order.code, 'received_at_shop', {
          actorType: 'seller',
          actorId: req.shop._id,
          leg: 'pickup',
        });
      }
      if (step === 'receive') await trips.completePickup(order.code, by);
      else await trips.collectFromShop(order.code, by);
    }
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
  const [orders, payouts, settings, outstanding, payoutRequest, driverPayouts] = await Promise.all([
    owedOrders({ 'shop.id': req.shop._id }),
    ShopPayout.find({ shop: req.shop._id }).sort({ at: -1 }).limit(50),
    getSettings(),
    outstandingCommission(req.shop),
    ShopPayoutRequest.findOne({ shop: req.shop._id, status: 'pending' }),
    owedByShop(req.shop),
  ]);
  const threshold = settings.assignment.commissionSettlementThreshold;
  const warnThreshold = settings.assignment.commissionWarnThreshold;
  const owed = await totals(orders);
  res.json({
    owed,
    // Lifetime, across every delivered booking ever made for this shop, not
    // just the still-unpaid ones above or the most recent payouts below.
    lifetime: await lifetimeTotals(req.shop, owed),
    orders: orders.slice(0, 100).map((order) => ({ code: order.code, ...orderEarning(order) })),
    payouts: payouts.map((p) => ({
      id: p.id,
      orders: p.orders,
      amount: p.amount,
      driverPaid: p.driverPaid ?? 0,
      reference: p.reference,
      at: p.at,
    })),
    // A seller's own ask to be paid what is owed, waiting on the admin.
    payoutRequest: payoutRequest && { id: payoutRequest.id, amount: payoutRequest.amount, orders: payoutRequest.orders },
    // The "handover to admin" box: what is owed, against the threshold that
    // blocks new bookings once reached, and the softer threshold that only warns.
    wallet: {
      outstandingCommission: outstanding,
      threshold,
      warnThreshold,
      commissionHold: req.shop.commissionHold,
      commissionWarn: req.shop.commissionWarn,
      progressPercent: threshold > 0 ? Math.min(100, Math.round((outstanding / threshold) * 100)) : 0,
      canPayOnline: razorpay.isConfigured() || process.env.NODE_ENV !== 'production',
    },
    // What is owed to the shop's own personal drivers: a COD leg stays here,
    // pending, until the shop confirms the driver handed over the cash left
    // after keeping their own fee (POST /earnings/driver-payouts/:driverId/confirm).
    // An online leg never appears here — it settles itself out of the next
    // payout, see services/shopEarnings.payShop.
    driverPayouts,
  });
});

/** The shop confirms a personal driver handed over the COD cash they were left holding. */
router.post('/earnings/driver-payouts/:driverId/confirm', async (req, res) => {
  const driverId = requireId(req.params.driverId, 'driver');
  const settled = await confirmCollection(req.shop, driverId);
  res.json({ ok: true, ...settled });
});

/** Starts an online payment of the shop's outstanding commission. */
router.post('/earnings/pay/init', async (req, res) => {
  const live = razorpay.isConfigured();
  if (!live && process.env.NODE_ENV === 'production') {
    throw new HttpError(503, 'Online payment is not available. Contact support to settle by another method.');
  }
  const outstanding = await outstandingCommission(req.shop);
  if (!outstanding) throw new HttpError(409, 'There is no outstanding commission to pay');

  const receipt = `COMM_${req.shop.id}_${crypto.randomBytes(6).toString('hex')}`;
  const gatewayOrderId = live ? await razorpay.createGatewayOrder(outstanding, receipt) : receipt;
  const demoPaymentId = live ? null : `PG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  res.json({
    amount: outstanding,
    gatewayOrderId,
    keyId: live ? razorpay.keyId() : null,
    ...(demoPaymentId && { demoPaymentId }),
  });
});

/** Verifies the payment and settles the shop's unpaid orders for it. */
router.post('/earnings/pay/verify', async (req, res) => {
  const live = razorpay.isConfigured();
  const { gatewayOrderId, gatewayPaymentId, signature, expected } = req.body ?? {};
  if (!text(gatewayOrderId) || !text(gatewayPaymentId)) throw new HttpError(400, 'Payment reference is required');
  if (live && !razorpay.isSigned(gatewayOrderId, gatewayPaymentId, signature)) {
    throw new HttpError(400, 'The payment could not be verified');
  }
  const sum = await totals(await owedOrders({ 'shop.id': req.shop._id }));
  const amount = Number(expected);
  if (!Number.isFinite(amount) || amount <= 0 || amount !== Math.round(Math.max(-sum.amount, 0) * 100) / 100) {
    throw new HttpError(409, 'The amount owed has changed. Refresh and try again.');
  }
  await payShop(req.shop, { expected: sum.amount, reference: gatewayPaymentId, paidBy: 'seller' });
  const outstanding = await outstandingCommission(req.shop);
  res.json({ ok: true, outstandingCommission: outstanding, commissionHold: Boolean(req.shop.commissionHold) });
});

/** The shop asks to be paid everything it is currently owed; the admin decides. */
router.post('/earnings/payout', async (req, res) => {
  const request = await requestShopPayout(req.shop);
  res.status(201).json({ id: request.id, amount: request.amount, orders: request.orders });
});

const isRegularOrder = (order) =>
  Boolean(order.batchId) ||
  (order.items ?? []).some((i) =>
    /\b(regular|daily)\b/i.test([i.categoryName, i.serviceType, i.category].filter(Boolean).join(' ')),
  );

/** Orders booked from this shop. The hand-over codes stay private. */
router.get('/orders', async (req, res) => {
  const orders = await Order.find({ 'shop.id': req.shop._id }).sort({ placedAt: -1 }).limit(100);
  const codes = orders.map((o) => o.code);
  const [accepted, pending] = await Promise.all([acceptedTrips(codes), pendingDriverSearches(codes)]);
  res.json({
    commissionHold: Boolean(req.shop.commissionHold),
    orders: orders.map((order) => {
      const { pickup, ret, legacy } = logistics.methodsOf(order);
      const open = !order.cancelled && order.stage < STAGE.DELIVERED;
      const assignmentView = (a) =>
        a?.state
          ? { state: a.state, estimatedMinutes: a.estimatedMinutes ?? null, deadlineAt: a.personalDeadlineAt ?? null }
          : null;
      return {
      code: order.code,
      // "Cancelled" or the stage, as before; `statusLabel` is the detailed status.
      status: order.cancelled ? 'Cancelled' : STAGES[order.stage],
      statusKey: logistics.statusOf(order).key,
      statusLabel: logistics.statusOf(order).label,
      stage: order.stage,
      pickupMethod: pickup,
      returnMethod: ret,
      legacy,
      pickupLeg: logistics.legView(order, 'pickup'),
      returnLeg: logistics.legView(order, 'return'),
      actions: stepsFor(order, accepted, pending).map((step) => ({
        step,
        label: (step === 'ready' || step === 'readyCollect') && !legacy && order.shop?.id ? 'Complete laundry process' : STEPS[step].label,
        needsOtp: Boolean(STEPS[step].otp),
        needsPieces: Boolean(STEPS[step].pieces),
      })),
      awaitingReturnChoice: Boolean(!order.cancelled && order.stage === STAGE.READY && order.returnDetails?.choicePending),
      // Needed to collect, deliver or check who is at the counter, and only while the order is open.
      ...(open && { phone: order.phone, address: order.address }),
      cashToCollect: open ? logistics.cashDue(order) : 0,
      balanceDue: order.balanceDue ?? 0,
      assignment: assignmentView(order.assignment),
      returnAssignment: assignmentView(order.returnAssignment),
      accepted: Boolean(order.sellerAcceptedAt),
      customerConfirmed: Boolean(order.returnDetails?.customerConfirmedAt),
      pendingChange: __logisticsChanges.pendingView(order),
      changeHistory: __logisticsChanges.historyView(order),
      timeline: logistics.timeline(order),
      pieces: order.pieces,
      canReject: canReject(order),
      received: Boolean(order.shopReceivedAt),
      customerName: order.customerName,
      items: order.items.map(({ name, qty, unit }) => ({ name, qty, unit })),
      addOnsCount: (order.addOns ?? []).length,
      subtotal: order.subtotal,
      pickupDay: order.pickupDay,
      deliveryDay: order.deliveryDay,
      batchId: order.batchId ?? null,
      batchIndex: order.batchIndex ?? null,
      batchTotal: order.batchTotal ?? null,
      isRegularDaily: isRegularOrder(order),
      instructions: order.instructions,
      placedAt: order.placedAt,
      };
    }),
  });
});

export default router;
