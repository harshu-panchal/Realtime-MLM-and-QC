const express = require('express');
const { Category, CATEGORY_STATUSES } = require('../../models/Category');
const { Subcategory } = require('../../models/Subcategory');
const { SellerService } = require('../../models/SellerService');
const { Order } = require('../../models/Order');
const { upload } = require('../../middleware/upload');
const { saveFile, removeFile } = require('../../utils/files');
const { contains, pageLimit, requireId } = require('../../utils/query');
const { toSlug } = require('../../utils/slug');
const { HttpError, text, parseWholeNumber } = require('../../utils/http');
const { inspectLegacyShopServices, migrateLegacyShopServices } = require('../../services/migration');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const router = express.Router();

const imageUrlOf = (category) =>
  category.image ? `/api/categories/${category._id}/image?v=${category.image.split('/').pop()}` : '';

function toClient(category, counts = {}) {
  return {
    id: String(category._id),
    name: category.name,
    slug: category.slug,
    description: category.description || '',
    image: category.image || '',
    imageUrl: imageUrlOf(category),
    status: category.status,
    displayOrder: category.displayOrder ?? 0,
    createdBy: category.createdBy || '',
    subcategoriesCount: counts.subcategoriesCount ?? 0,
    sellerServicesCount: counts.sellerServicesCount ?? 0,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

function readFields(body, existing = null) {
  const name = text(body?.name ?? existing?.name);
  if (name.length < 2 || name.length > 60) {
    throw new HttpError(400, 'Category name must be between 2 and 60 characters');
  }
  const rawSlug = body?.slug !== undefined ? text(body.slug) : existing ? existing.slug : name;
  const slug = toSlug(rawSlug || name);
  if (!slug || slug.length > 80) {
    throw new HttpError(400, 'Category slug must contain letters or numbers');
  }
  const description = body?.description !== undefined ? text(body.description) : (existing?.description ?? '');
  if (description.length > 300) {
    throw new HttpError(400, 'Description can have up to 300 characters');
  }
  const status = body?.status !== undefined ? text(body.status) : (existing?.status ?? 'active');
  if (!CATEGORY_STATUSES.includes(status)) {
    throw new HttpError(400, 'Status must be active or inactive');
  }
  const displayOrderRaw = body?.displayOrder !== undefined ? text(body.displayOrder) : String(existing?.displayOrder ?? 0);
  const displayOrder = parseWholeNumber(displayOrderRaw === '' ? '0' : displayOrderRaw, {
    label: 'Display order',
    min: 0,
    max: 10000,
  });

  return { name, nameLower: name.toLowerCase(), slug, description, status, displayOrder };
}

async function assertUniqueCategory({ nameLower, slug }, excludeId = null) {
  const filter = {
    $or: [{ nameLower }, { slug }],
    ...(excludeId && { _id: { $ne: excludeId } }),
  };
  const conflict = await Category.findOne(filter).lean();
  if (!conflict) return;
  if (conflict.nameLower === nameLower) {
    throw new HttpError(409, 'A category with this name already exists');
  }
  throw new HttpError(409, 'A category with this slug already exists');
}

async function countAssociations(categoryIds) {
  if (!categoryIds.length) return new Map();
  const [subCounts, svcCounts] = await Promise.all([
    Subcategory.aggregate([
      { $match: { categoryId: { $in: categoryIds } } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]),
    SellerService.aggregate([
      { $match: { categoryId: { $in: categoryIds } } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]),
  ]);

  const map = new Map();
  for (const row of subCounts) {
    const entry = map.get(String(row._id)) ?? { subcategoriesCount: 0, sellerServicesCount: 0 };
    entry.subcategoriesCount = row.count;
    map.set(String(row._id), entry);
  }
  for (const row of svcCounts) {
    const entry = map.get(String(row._id)) ?? { subcategoriesCount: 0, sellerServicesCount: 0 };
    entry.sellerServicesCount = row.count;
    map.set(String(row._id), entry);
  }
  return map;
}

async function saveCategory(category, req, isNew) {
  const fields = readFields(req.body, isNew ? null : category);
  await assertUniqueCategory(fields, isNew ? null : category._id);

  if (req.file && req.file.size > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Category image must be smaller than 2 MB');
  }

  const oldImage = category.image || '';
  const keepsImage = Boolean(oldImage) && text(req.body?.removeImage) !== 'true';
  const newImage = req.file ? await saveFile(req.file, 'categories') : null;

  category.set({
    ...fields,
    image: newImage ?? (keepsImage ? oldImage : ''),
    ...(isNew && { createdBy: req.admin?.email || String(req.admin?._id || 'admin') }),
  });

  try {
    await category.save();
  } catch (err) {
    await removeFile(newImage);
    if (err.code === 11000) throw new HttpError(409, 'A category with this name or slug already exists');
    throw err;
  }

  if (category.image !== oldImage) await removeFile(oldImage);
  const counts = await countAssociations([category._id]);
  return toClient(category, counts.get(String(category._id)));
}

router.get('/', async (req, res) => {
  const search = text(req.query.search);
  const status = text(req.query.status);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = pageLimit(req.query.limit, 50);

  const filter = {};
  if (CATEGORY_STATUSES.includes(status)) filter.status = status;
  if (search) {
    const rx = contains(search);
    filter.$or = [{ name: rx }, { slug: rx }, { description: rx }];
  }

  const [total, rows] = await Promise.all([
    Category.countDocuments(filter),
    Category.find(filter)
      .sort({ displayOrder: 1, name: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);

  const counts = await countAssociations(rows.map((c) => c._id));
  res.json({
    categories: rows.map((cat) => toClient(cat, counts.get(String(cat._id)))),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
});

router.get('/migration/report', async (_req, res) => {
  const report = await inspectLegacyShopServices();
  res.json(report);
});

router.post('/migration/run', async (req, res) => {
  const dryRun = req.body?.dryRun === true;
  const result = await migrateLegacyShopServices({ dryRun });
  res.json(result);
});

router.post('/', upload.single('image'), async (req, res) => {
  const category = await saveCategory(new Category(), req, true);
  res.status(201).json({ category });
});

router.put('/:id', upload.single('image'), async (req, res) => {
  const existing = await Category.findById(requireId(req.params.id, 'Category'));
  if (!existing) throw new HttpError(404, 'Category not found');
  const category = await saveCategory(existing, req, false);
  res.json({ category });
});

router.patch('/:id/status', async (req, res) => {
  const existing = await Category.findById(requireId(req.params.id, 'Category'));
  if (!existing) throw new HttpError(404, 'Category not found');

  let nextStatus = text(req.body?.status);
  if (!nextStatus && typeof req.body?.active === 'boolean') {
    nextStatus = req.body.active ? 'active' : 'inactive';
  }
  if (!CATEGORY_STATUSES.includes(nextStatus)) {
    throw new HttpError(400, 'Status must be active or inactive');
  }

  existing.status = nextStatus;
  await existing.save();
  const counts = await countAssociations([existing._id]);
  res.json({ category: toClient(existing, counts.get(String(existing._id))) });
});

router.delete('/:id', async (req, res) => {
  const category = await Category.findById(requireId(req.params.id, 'Category'));
  if (!category) throw new HttpError(404, 'Category not found');

  const [subCount, serviceCount, orderCount] = await Promise.all([
    Subcategory.countDocuments({ categoryId: category._id }),
    SellerService.countDocuments({ categoryId: category._id }),
    Order.countDocuments({
      $or: [{ 'items.categoryId': category._id }, { 'items.category': String(category._id) }],
    }),
  ]);

  if (subCount > 0 || serviceCount > 0 || orderCount > 0) {
    throw new HttpError(
      409,
      'Cannot permanently delete a category that has subcategories, seller services, or historical bookings. Deactivate it instead.',
    );
  }

  await category.deleteOne();
  await removeFile(category.image);
  res.json({ ok: true, id: String(category._id) });
});

module.exports = router;
