/** Which shops serve an address: approved, open, and near enough to it. */
import mongoose from 'mongoose';
import { Shop } from '../models/Shop.js';
import { SellerService } from '../models/SellerService.js';
import { distanceKm } from './serviceArea.js';
import { hasPoint } from './distance.js';
import { HttpError } from '../utils/http.js';
import * as __logistics from './logistics.js';

/** Only legacy embedded categories with available items. */
const onSale = (shop) =>
  (shop.categories || [])
    .map((category) => ({ category, items: (category.items || []).filter((item) => item.available) }))
    .filter((entry) => entry.items.length > 0);

const categoryImageUrl = (cat) =>
  cat?.image ? `/api/categories/${cat._id}/image?v=${cat.image.split('/').pop()}` : '';

/**
 * The shop's active service menu combining centralized SellerService entries
 * (backed by active Admin Categories & Subcategories) with any unmigrated legacy
 * Shop.categories items for backward compatibility.
 */
async function shopServices(shop, { session } = {}) {
  const services = await SellerService.find({ sellerId: shop._id, status: 'active' })
    .populate('categoryId', 'name slug image status displayOrder')
    .populate('subcategoryId', 'name slug image status displayOrder')
    .sort({ itemName: 1 })
    .session(session ?? null);

  const centralizedIds = new Set();
  const list = [];

  for (const svc of services) {
    const cat = svc.categoryId;
    const sub = svc.subcategoryId;
    if (!cat || !sub || cat.status !== 'active' || sub.status !== 'active') continue;
    centralizedIds.add(svc.id);
    if (svc.legacySource?.legacyItemId) centralizedIds.add(String(svc.legacySource.legacyItemId));

    list.push({
      id: svc.id,
      category: String(cat._id),
      categoryId: String(cat._id),
      categoryName: cat.name,
      categoryOrder: cat.displayOrder ?? 0,
      categoryImageUrl: categoryImageUrl(cat),
      subcategoryId: String(sub._id),
      subcategoryName: sub.name,
      subcategoryOrder: sub.displayOrder ?? 0,
      serviceType: cat.slug || String(cat._id),
      days: svc.days ?? 2,
      name: svc.itemName,
      unit: svc.pricingModel ?? 'piece',
      price: svc.price,
    });
  }

  for (const { category, items } of onSale(shop)) {
    for (const item of items) {
      if (centralizedIds.has(item.id)) continue;
      list.push({
        id: item.id,
        category: category.id,
        categoryId: null,
        categoryName: category.name,
        categoryOrder: 9999,
        categoryImageUrl: '',
        subcategoryId: null,
        subcategoryName: '',
        subcategoryOrder: 9999,
        serviceType: category.type,
        days: category.days,
        name: item.name,
        unit: item.pricingModel,
        price: item.price,
      });
    }
  }

  list.sort(
    (a, b) =>
      a.categoryOrder - b.categoryOrder ||
      a.subcategoryOrder - b.subcategoryOrder ||
      a.name.localeCompare(b.name),
  );
  return list;
}

/** Where the profile picture is served. The file name makes a new one load afresh. */
const photoPath = (shop) => (shop.photo ? `/photos/${shop.id}?v=${shop.photo.split('/').pop()}` : null);

const summary = (shop, categoryNames = null) => ({
  id: shop.id,
  photo: photoPath(shop),
  name: shop.name,
  address: shop.address,
  categories: categoryNames ?? onSale(shop).map(({ category }) => category.name),
});

/**
 * Shops a customer can book: approved, open, within the admin's service
 * radius of the customer's location, and offering one way in and one way
 * back under today's settings. Without a pinned location there are none.
 */
async function shopsNear(customerLocation, settings) {
  if (!hasPoint(customerLocation)) return [];
  const shops = await Shop.find({ status: 'approved', open: true }).sort({ name: 1 });
  const logistics = __logistics;
  const nearby = shops.filter((shop) => {
    if (!hasPoint(shop.location)) return false;
    const km = distanceKm(shop.location, customerLocation);
    if (km == null || km > settings.discovery.radiusKm) return false;
    return logistics.bookable(logistics.optionsFor(settings, shop));
  });
  if (!nearby.length) return [];

  const shopIds = nearby.map((s) => s._id);
  const sellerServices = await SellerService.find({ sellerId: { $in: shopIds }, status: 'active' })
    .populate('categoryId', 'name status displayOrder')
    .populate('subcategoryId', 'status');

  const catsByShop = new Map();
  for (const svc of sellerServices) {
    if (svc.categoryId?.status !== 'active' || svc.subcategoryId?.status !== 'active') continue;
    const sid = String(svc.sellerId);
    const map = catsByShop.get(sid) ?? new Map();
    map.set(String(svc.categoryId._id), {
      name: svc.categoryId.name,
      order: svc.categoryId.displayOrder ?? 0,
    });
    catsByShop.set(sid, map);
  }

  return nearby
    .map((shop) => {
      const activeCats = [...(catsByShop.get(shop.id)?.values() ?? [])]
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
        .map((c) => c.name);
      const legacyCats = onSale(shop).map(({ category }) => category.name);
      const merged = [...new Set([...activeCats, ...legacyCats])];
      return { shop, categories: merged };
    })
    .filter((entry) => entry.categories.length > 0);
}

/** The shop with this id if it can take orders, or an error saying so. */
async function openShop(id, { session } = {}) {
  const shop = mongoose.isValidObjectId(id)
    ? await Shop.findOne({ _id: id, status: 'approved', open: true }).session(session ?? null)
    : null;
  if (!shop) throw new HttpError(409, 'This shop is not taking orders right now');
  // Outstanding commission at or above the admin's threshold: no new
  // bookings until it is paid down. Orders already placed are unaffected.
  if (shop.commissionHold) throw new HttpError(403, 'This shop cannot take new bookings until its outstanding commission is paid.');
  return shop;
}

function assertServes(shop, customerLocation, settings) {
  const km = hasPoint(shop.location) && hasPoint(customerLocation) ? distanceKm(shop.location, customerLocation) : null;
  if (km == null || km > settings.discovery.radiusKm) {
    throw new HttpError(409, `${shop.name} does not serve this address. Choose another address or shop.`);
  }
}

export { photoPath, shopServices, summary, shopsNear, openShop, assertServes };
