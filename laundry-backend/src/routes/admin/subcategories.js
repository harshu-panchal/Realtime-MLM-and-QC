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

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const router = express.Router();

const imageUrlOf = (sub) =>
  sub.image ? `/api/subcategories/${sub._id}/image?v=${sub.image.split('/').pop()}` : '';

function toClient(sub, serviceCount = 0) {
  const parent = sub.categoryId && typeof sub.categoryId === 'object' && sub.categoryId._id ? sub.categoryId : null;
  return {
    id: String(sub._id),
    name: sub.name,
    slug: sub.slug,
    categoryId: parent ? String(parent._id) : String(sub.categoryId),
    categoryName: parent?.name ?? '',
    categoryStatus: parent?.status ?? '',
    description: sub.description || '',
    image: sub.image || '',
    imageUrl: imageUrlOf(sub),
    status: sub.status,
    displayOrder: sub.displayOrder ?? 0,
    createdBy: sub.createdBy || '',
    sellerServicesCount: serviceCount,
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  };
}

async function readFields(body, existing = null) {
  const rawCategoryId = body?.categoryId !== undefined ? text(body.categoryId) : existing ? String(existing.categoryId) : '';
  const categoryId = requireId(rawCategoryId, 'Parent category');
  const category = await Category.findById(categoryId);
  if (!category) throw new HttpError(404, 'Parent category not found');

  const isCreating = !existing;
  const changingParent = existing && String(existing.categoryId) !== String(category._id);
  if ((isCreating || changingParent) && category.status !== 'active') {
    throw new HttpError(409, 'Select an active parent category');
  }

  const name = text(body?.name ?? existing?.name);
  if (name.length < 2 || name.length > 60) {
    throw new HttpError(400, 'Subcategory name must be between 2 and 60 characters');
  }
  const rawSlug = body?.slug !== undefined ? text(body.slug) : existing ? existing.slug : name;
  const slug = toSlug(rawSlug || name);
  if (!slug || slug.length > 80) {
    throw new HttpError(400, 'Subcategory slug must contain letters or numbers');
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

  return {
    category,
    fields: { categoryId: category._id, name, nameLower: name.toLowerCase(), slug, description, status, displayOrder },
  };
}

async function assertUniqueSubcategory({ categoryId, nameLower, slug }, excludeId = null) {
  const conflict = await Subcategory.findOne({
    categoryId,
    $or: [{ nameLower }, { slug }],
    ...(excludeId && { _id: { $ne: excludeId } }),
  }).lean();
  if (!conflict) return;
  if (conflict.nameLower === nameLower) {
    throw new HttpError(409, 'This subcategory already exists under the selected category');
  }
  throw new HttpError(409, 'A subcategory with this slug already exists under the selected category');
}

async function countSellerServices(subcategoryIds) {
  if (!subcategoryIds.length) return new Map();
  const rows = await SellerService.aggregate([
    { $match: { subcategoryId: { $in: subcategoryIds } } },
    { $group: { _id: '$subcategoryId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

async function saveSubcategory(sub, req, isNew) {
  const { fields } = await readFields(req.body, isNew ? null : sub);
  await assertUniqueSubcategory(fields, isNew ? null : sub._id);

  if (req.file && req.file.size > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Subcategory image must be smaller than 2 MB');
  }

  const oldImage = sub.image || '';
  const keepsImage = Boolean(oldImage) && text(req.body?.removeImage) !== 'true';
  const newImage = req.file ? await saveFile(req.file, 'subcategories') : null;

  sub.set({
    ...fields,
    image: newImage ?? (keepsImage ? oldImage : ''),
    ...(isNew && { createdBy: req.admin?.email || String(req.admin?._id || 'admin') }),
  });

  try {
    await sub.save();
  } catch (err) {
    await removeFile(newImage);
    if (err.code === 11000) {
      throw new HttpError(409, 'This subcategory already exists under the selected category');
    }
    throw err;
  }

  if (sub.image !== oldImage) await removeFile(oldImage);
  await sub.populate('categoryId', 'name slug status');
  const counts = await countSellerServices([sub._id]);
  return toClient(sub, counts.get(String(sub._id)) ?? 0);
}

router.get('/', async (req, res) => {
  const categoryId = text(req.query.categoryId);
  const search = text(req.query.search);
  const status = text(req.query.status);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = pageLimit(req.query.limit, 50);

  const filter = {};
  if (categoryId && categoryId !== 'all') filter.categoryId = requireId(categoryId, 'Category');
  if (CATEGORY_STATUSES.includes(status)) filter.status = status;
  if (search) {
    const rx = contains(search);
    filter.$or = [{ name: rx }, { slug: rx }, { description: rx }];
  }

  const [total, rows, allCategories] = await Promise.all([
    Subcategory.countDocuments(filter),
    Subcategory.find(filter)
      .populate('categoryId', 'name slug status')
      .sort({ displayOrder: 1, name: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Category.find().sort({ displayOrder: 1, name: 1 }).select('name slug status displayOrder'),
  ]);

  const counts = await countSellerServices(rows.map((s) => s._id));
  res.json({
    subcategories: rows.map((sub) => toClient(sub, counts.get(String(sub._id)) ?? 0)),
    categories: allCategories.map((c) => ({
      id: String(c._id),
      name: c.name,
      slug: c.slug,
      status: c.status,
      displayOrder: c.displayOrder ?? 0,
    })),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
});

router.get('/:id/services', async (req, res) => {
  const subcategory = await Subcategory.findById(requireId(req.params.id, 'Subcategory')).populate('categoryId', 'name status');
  if (!subcategory) throw new HttpError(404, 'Subcategory not found');

  const services = await SellerService.find({ subcategoryId: subcategory._id })
    .populate('sellerId', 'name ownerName phone status')
    .sort({ itemName: 1 });

  res.json({
    subcategory: toClient(subcategory, services.length),
    services: services.map((s) => ({
      id: String(s._id),
      itemName: s.itemName,
      price: s.price,
      status: s.status,
      sellerId: s.sellerId ? String(s.sellerId._id) : '',
      sellerName: s.sellerId?.name || s.sellerId?.ownerName || 'Removed shop',
      sellerPhone: s.sellerId?.phone || '',
      sellerStatus: s.sellerId?.status || '',
      createdAt: s.createdAt,
    })),
  });
});

router.post('/', upload.single('image'), async (req, res) => {
  const subcategory = await saveSubcategory(new Subcategory(), req, true);
  res.status(201).json({ subcategory });
});

router.put('/:id', upload.single('image'), async (req, res) => {
  const existing = await Subcategory.findById(requireId(req.params.id, 'Subcategory'));
  if (!existing) throw new HttpError(404, 'Subcategory not found');
  const subcategory = await saveSubcategory(existing, req, false);
  res.json({ subcategory });
});

router.patch('/:id/status', async (req, res) => {
  const existing = await Subcategory.findById(requireId(req.params.id, 'Subcategory')).populate('categoryId', 'name slug status');
  if (!existing) throw new HttpError(404, 'Subcategory not found');

  let nextStatus = text(req.body?.status);
  if (!nextStatus && typeof req.body?.active === 'boolean') {
    nextStatus = req.body.active ? 'active' : 'inactive';
  }
  if (!CATEGORY_STATUSES.includes(nextStatus)) {
    throw new HttpError(400, 'Status must be active or inactive');
  }

  existing.status = nextStatus;
  await existing.save();
  const counts = await countSellerServices([existing._id]);
  res.json({ subcategory: toClient(existing, counts.get(String(existing._id)) ?? 0) });
});

router.delete('/:id', async (req, res) => {
  const subcategory = await Subcategory.findById(requireId(req.params.id, 'Subcategory'));
  if (!subcategory) throw new HttpError(404, 'Subcategory not found');

  const [serviceCount, orderCount] = await Promise.all([
    SellerService.countDocuments({ subcategoryId: subcategory._id }),
    Order.countDocuments({ 'items.subcategoryId': subcategory._id }),
  ]);

  if (serviceCount > 0 || orderCount > 0) {
    throw new HttpError(
      409,
      'Cannot permanently delete a subcategory referenced by seller services or historical bookings. Deactivate it instead.',
    );
  }

  await subcategory.deleteOne();
  await removeFile(subcategory.image);
  res.json({ ok: true, id: String(subcategory._id) });
});

module.exports = router;
