/** Which shops serve an address: approved, open, and pinned in the same zone. */
const mongoose = require('mongoose');
const { Shop } = require('../models/Shop');
const { zoneAt } = require('./zones');
const { HttpError } = require('../utils/http');

/** Only categories with something to sell, and only the items on sale. */
const onSale = (shop) =>
  shop.categories
    .map((category) => ({ category, items: category.items.filter((item) => item.available) }))
    .filter((entry) => entry.items.length > 0);

/** The shop's price list, in the same shape as the general catalogue. */
const shopServices = (shop) =>
  onSale(shop).flatMap(({ category, items }) =>
    items.map((item) => ({
      id: item.id,
      category: category.id,
      categoryName: category.name,
      serviceType: category.type,
      days: category.days,
      name: item.name,
      unit: item.pricingModel,
      price: item.price,
    })),
  );

/** Where the profile picture is served. The file name makes a new one load afresh. */
const photoPath = (shop) => (shop.photo ? `/photos/${shop.id}?v=${shop.photo.split('/').pop()}` : null);

const summary = (shop) => ({
  id: shop.id,
  photo: photoPath(shop),
  name: shop.name,
  address: shop.address,
  categories: onSale(shop).map(({ category }) => category.name),
});

/** Shops a customer in this zone can book. Without a zone there are none. */
async function shopsIn(zones, zone) {
  if (!zone) return [];
  const shops = await Shop.find({ status: 'approved', open: true }).sort({ name: 1 });
  return shops.filter((shop) => zoneAt(zones, shop.location)?.id === zone.id && onSale(shop).length);
}

/** The shop with this id if it can take orders, or an error saying so. */
async function openShop(id, { session } = {}) {
  const shop = mongoose.isValidObjectId(id)
    ? await Shop.findOne({ _id: id, status: 'approved', open: true }).session(session ?? null)
    : null;
  if (!shop) throw new HttpError(409, 'This shop is not taking orders right now');
  return shop;
}

function assertServes(shop, zones, zone) {
  if (!zone || zoneAt(zones, shop.location)?.id !== zone.id) {
    throw new HttpError(409, `${shop.name} does not serve this address. Choose another address or shop.`);
  }
}

module.exports = { photoPath, shopServices, summary, shopsIn, openShop, assertServes };
