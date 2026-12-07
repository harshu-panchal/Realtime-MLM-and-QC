const { Category } = require('../models/Category');
const { Subcategory } = require('../models/Subcategory');
const { SellerService } = require('../models/SellerService');
const { Shop } = require('../models/Shop');
const { SERVICE_CATEGORIES } = require('../models/Catalog');
const { toSlug } = require('../utils/slug');

/**
 * Inspects legacy Shop.categories embedded items against centralized Admin Category/Subcategory records.
 * Only maps when a target (categoryId, subcategoryId) is completely unambiguous.
 */
async function inspectLegacyShopServices() {
  const [shops, categories, subcategories, existingServices] = await Promise.all([
    Shop.find({ 'categories.0': { $exists: true } }).lean(),
    Category.find().lean(),
    Subcategory.find().lean(),
    SellerService.find().select('_id sellerId legacySource').lean(),
  ]);

  const migratedIds = new Set();
  for (const svc of existingServices) {
    migratedIds.add(String(svc._id));
    if (svc.legacySource?.legacyItemId) {
      migratedIds.add(String(svc.legacySource.legacyItemId));
    }
  }

  // Build uniqueness maps for unambiguous resolution
  const categoriesByKey = new Map();
  for (const cat of categories) {
    for (const key of new Set([cat.nameLower, cat.slug].filter(Boolean))) {
      const list = categoriesByKey.get(key) ?? [];
      list.push(cat);
      categoriesByKey.set(key, list);
    }
  }

  const subsByCatId = new Map();
  const subsByKey = new Map();
  for (const sub of subcategories) {
    const cid = String(sub.categoryId);
    const list = subsByCatId.get(cid) ?? [];
    list.push(sub);
    subsByCatId.set(cid, list);

    for (const key of new Set([sub.nameLower, sub.slug].filter(Boolean))) {
      const kList = subsByKey.get(key) ?? [];
      kList.push(sub);
      subsByKey.set(key, kList);
    }
  }

  const categoryById = new Map(categories.map((c) => [String(c._id), c]));

  const resolveLegacyCategory = (shopCat) => {
    const nameKey = String(shopCat.name || '').trim().toLowerCase();
    const slugKey = toSlug(shopCat.name || '');
    const typeKey = String(shopCat.type || '').trim().toLowerCase();
    const typeLabelKey = SERVICE_CATEGORIES[typeKey] ? SERVICE_CATEGORIES[typeKey].toLowerCase() : '';

    // 1. Exact unique match on Subcategory name/slug directly -> implies unique parent Category too.
    for (const key of new Set([nameKey, slugKey].filter(Boolean))) {
      const subMatches = subsByKey.get(key);
      if (subMatches?.length === 1) {
        const sub = subMatches[0];
        const cat = categoryById.get(String(sub.categoryId));
        if (cat) return { category: cat, subcategory: sub };
      }
    }

    // 2. Exact unique match on Category name/slug (or legacy type if unique), and that Category has exactly 1 Subcategory.
    for (const key of new Set([nameKey, slugKey, typeKey, typeLabelKey].filter(Boolean))) {
      const catMatches = categoriesByKey.get(key);
      if (catMatches?.length === 1) {
        const cat = catMatches[0];
        const children = subsByCatId.get(String(cat._id)) ?? [];
        if (children.length === 1) {
          return { category: cat, subcategory: children[0] };
        }
        return {
          reason:
            children.length === 0
              ? `Category "${cat.name}" has no subcategories yet`
              : `Category "${cat.name}" has multiple subcategories; pick the right subcategory manually`,
        };
      }
    }

    return {
      reason: `No unambiguous Category or Subcategory match found for "${shopCat.name}"`,
    };
  };

  let alreadyMigrated = 0;
  const ready = [];
  const needsReview = [];

  for (const shop of shops) {
    for (const shopCat of shop.categories || []) {
      const resolved = resolveLegacyCategory(shopCat);
      for (const item of shopCat.items || []) {
        const itemId = String(item._id);
        if (migratedIds.has(itemId)) {
          alreadyMigrated += 1;
          continue;
        }
        if (resolved.category && resolved.subcategory) {
          ready.push({
            itemId,
            sellerId: String(shop._id),
            shopName: shop.name || shop.ownerName,
            legacyCategoryId: String(shopCat._id),
            legacyCategoryName: shopCat.name,
            legacyCategoryType: shopCat.type || '',
            itemName: item.name,
            price: item.price,
            pricingModel: item.pricingModel || 'piece',
            days: shopCat.days || 2,
            status: item.available === false ? 'inactive' : 'active',
            targetCategoryId: String(resolved.category._id),
            targetCategoryName: resolved.category.name,
            targetSubcategoryId: String(resolved.subcategory._id),
            targetSubcategoryName: resolved.subcategory.name,
          });
        } else {
          needsReview.push({
            itemId,
            sellerId: String(shop._id),
            shopName: shop.name || shop.ownerName,
            legacyCategoryId: String(shopCat._id),
            legacyCategoryName: shopCat.name,
            legacyCategoryType: shopCat.type || '',
            itemName: item.name,
            price: item.price,
            reason: resolved.reason,
          });
        }
      }
    }
  }

  return { alreadyMigrated, ready, needsReview };
}

/**
 * Safely migrates unambiguous legacy Shop.categories items into SellerService records
 * preserving original item ObjectIds without modifying or deleting existing Shop.categories.
 */
async function migrateLegacyShopServices({ dryRun = false } = {}) {
  const inspection = await inspectLegacyShopServices();
  if (dryRun) {
    return {
      dryRun: true,
      migratedCount: 0,
      readyCount: inspection.ready.length,
      alreadyMigrated: inspection.alreadyMigrated,
      needsReviewCount: inspection.needsReview.length,
      ready: inspection.ready,
      needsReview: inspection.needsReview,
    };
  }

  let migratedCount = 0;
  const skippedDuplicates = [];

  for (const row of inspection.ready) {
    try {
      await SellerService.create({
        _id: row.itemId,
        sellerId: row.sellerId,
        categoryId: row.targetCategoryId,
        subcategoryId: row.targetSubcategoryId,
        itemName: row.itemName,
        price: row.price,
        status: row.status,
        pricingModel: row.pricingModel,
        days: row.days,
        legacySource: {
          shopCategoryId: row.legacyCategoryId,
          shopCategoryName: row.legacyCategoryName,
          shopCategoryType: row.legacyCategoryType,
          legacyItemId: row.itemId,
        },
      });
      migratedCount += 1;
    } catch (err) {
      // Never overwrite existing records or fail batch on collisions; move to manual review.
      skippedDuplicates.push({ ...row, reason: err.code === 11000 ? 'Duplicate SellerService exists' : err.message });
    }
  }

  return {
    dryRun: false,
    migratedCount,
    alreadyMigrated: inspection.alreadyMigrated,
    needsReviewCount: inspection.needsReview.length + skippedDuplicates.length,
    needsReview: [...inspection.needsReview, ...skippedDuplicates],
  };
}

module.exports = { inspectLegacyShopServices, migrateLegacyShopServices };
