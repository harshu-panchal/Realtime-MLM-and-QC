import LaundryCategory, { LAUNDRY_PRICING_UNITS } from "../models/laundryCategory.js";

function hasOwn(obj, key) {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

function normalizePrice(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Extracts and validates laundry-specific service/pricing fields from a request body.
 * Only keys present on `body` are returned so partial updates preserve existing values.
 */
export function parseLaundryFields(body = {}) {
  const parsed = {};

  if (hasOwn(body, "price")) {
    parsed.price = body.price === "" || body.price === null ? 0 : normalizePrice(body.price);
  }
  if (hasOwn(body, "pricingUnit")) {
    const unit = String(body.pricingUnit || "").trim();
    if (LAUNDRY_PRICING_UNITS.includes(unit)) {
      parsed.pricingUnit = unit;
    }
  }
  if (hasOwn(body, "turnaroundTime")) {
    parsed.turnaroundTime = String(body.turnaroundTime || "").trim();
  }
  if (hasOwn(body, "description")) {
    parsed.description = String(body.description || "").trim();
  }

  return parsed;
}

/**
 * Keeps the dedicated LaundryCategory collection synchronized with a Category document
 * whenever its `businessType` is `"laundry"`, and removes stale rows when changed away.
 */
export async function syncLaundryCategoryForCategory(categoryDoc, laundryFields = {}) {
  if (!categoryDoc || !categoryDoc._id) return null;

  const categoryId = categoryDoc._id;
  if (categoryDoc.businessType !== "laundry") {
    if (typeof LaundryCategory.deleteOne === "function") {
      await LaundryCategory.deleteOne({ categoryId });
    }
    return null;
  }

  const updateSet = {
    categoryId,
    parentId: categoryDoc.parentId || null,
    type: categoryDoc.type || "header",
    name: categoryDoc.name,
    slug: categoryDoc.slug,
    description: hasOwn(laundryFields, "description")
      ? laundryFields.description
      : String(categoryDoc.description || "").trim(),
    image: categoryDoc.image || "",
    iconId: categoryDoc.iconId || "",
    sortOrder: Number.isFinite(Number(categoryDoc.sortOrder)) ? Number(categoryDoc.sortOrder) : 0,
    status: categoryDoc.status || "active",
  };

  if (hasOwn(laundryFields, "price")) {
    updateSet.price = laundryFields.price;
  }
  if (hasOwn(laundryFields, "pricingUnit")) {
    updateSet.pricingUnit = laundryFields.pricingUnit;
  }
  if (hasOwn(laundryFields, "turnaroundTime")) {
    updateSet.turnaroundTime = laundryFields.turnaroundTime;
  }

  const setOnInsert = {};
  if (!hasOwn(updateSet, "price")) setOnInsert.price = 0;
  if (!hasOwn(updateSet, "pricingUnit")) setOnInsert.pricingUnit = "per_piece";
  if (!hasOwn(updateSet, "turnaroundTime")) setOnInsert.turnaroundTime = "";

  const updatePayload = Object.keys(setOnInsert).length
    ? { $set: updateSet, $setOnInsert: setOnInsert }
    : { $set: updateSet };

  return LaundryCategory.findOneAndUpdate(
    { categoryId },
    updatePayload,
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
}

/**
 * Deletes LaundryCategory rows linked to any of the deleted Category IDs.
 */
export async function deleteLaundryCategoriesByCategoryIds(categoryIds = []) {
  const ids = categoryIds.filter(Boolean);
  if (!ids.length || typeof LaundryCategory.deleteMany !== "function") return;
  await LaundryCategory.deleteMany({ categoryId: { $in: ids } });
}

function collectLaundryCategoryIds(nodes, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (const node of nodes) {
    if (!node) continue;
    if (node.businessType === "laundry" && node._id) {
      out.push(node._id);
    }
    if (Array.isArray(node.children) && node.children.length) {
      collectLaundryCategoryIds(node.children, out);
    }
  }
  return out;
}

function applyLaundryMap(nodes, byCategoryId) {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!node) continue;
    if (node.businessType === "laundry" && node._id) {
      const meta = byCategoryId.get(String(node._id));
      if (meta) {
        node.price = meta.price ?? 0;
        node.pricingUnit = meta.pricingUnit || "per_piece";
        node.turnaroundTime = meta.turnaroundTime || "";
        node.laundryCategoryId = meta._id;
        if (!node.description && meta.description) {
          node.description = meta.description;
        }
      } else {
        node.price = node.price ?? 0;
        node.pricingUnit = node.pricingUnit || "per_piece";
        node.turnaroundTime = node.turnaroundTime || "";
      }
    }
    if (Array.isArray(node.children) && node.children.length) {
      applyLaundryMap(node.children, byCategoryId);
    }
  }
}

/**
 * Enriches flat arrays or nested category trees with LaundryCategory pricing/service
 * metadata whenever any node has `businessType === "laundry"`.
 */
export async function attachLaundryFields(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return categories;
  const laundryIds = collectLaundryCategoryIds(categories);
  if (laundryIds.length === 0) return categories;

  const laundryDocs = await LaundryCategory.find({
    categoryId: { $in: laundryIds },
  })
    .select("_id categoryId price pricingUnit turnaroundTime description")
    .lean();

  const byCategoryId = new Map(
    laundryDocs.map((doc) => [String(doc.categoryId), doc]),
  );
  applyLaundryMap(categories, byCategoryId);
  return categories;
}
