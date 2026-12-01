const express = require('express');
const { Banner, BANNER_THEMES, BANNER_LIMITS } = require('../../models/Banner');
const { SERVICE_CATEGORIES } = require('../../models/Catalog');
const { upload } = require('../../middleware/upload');
const { saveFile, removeFile } = require('../../utils/files');
const { requireId } = require('../../utils/query');
const { HttpError, text } = require('../../utils/http');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const router = express.Router();

/** Every change returns the whole list, which replaces what is shown. */
async function respond(res, status = 200) {
  const banners = await Banner.find().sort({ _id: 1 });
  res.status(status).json({
    themes: BANNER_THEMES,
    categories: SERVICE_CATEGORIES,
    limits: BANNER_LIMITS,
    banners: banners.map((banner) => banner.toClient()),
  });
}

function readFields(body) {
  const fields = {};
  for (const [name, max] of Object.entries(BANNER_LIMITS)) {
    fields[name] = text(body?.[name]);
    if (fields[name].length > max) {
      throw new HttpError(400, `The ${name} can have up to ${max} characters`);
    }
  }
  fields.theme = text(body?.theme);
  fields.category = text(body?.category);
  if (!Object.hasOwn(BANNER_THEMES, fields.theme)) throw new HttpError(400, 'Choose a colour');
  if (!Object.hasOwn(SERVICE_CATEGORIES, fields.category)) {
    throw new HttpError(400, 'Choose a category');
  }
  return fields;
}

/** Validates and stores the form, replacing or removing the old picture. */
async function saveBanner(banner, req) {
  const fields = readFields(req.body);
  const oldImage = banner.image;
  const keepsImage = oldImage && text(req.body?.removeImage) !== 'true';

  if (!fields.title && !req.file && !keepsImage) {
    throw new HttpError(400, 'Add a title or a picture');
  }
  if (req.file && req.file.size > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'The picture must be smaller than 2 MB');
  }

  const newImage = req.file ? await saveFile(req.file, 'banners') : null;
  banner.set({ ...fields, image: newImage ?? (keepsImage ? oldImage : '') });
  try {
    await banner.save();
  } catch (err) {
    await removeFile(newImage);
    throw err;
  }
  if (banner.image !== oldImage) await removeFile(oldImage);
}

async function findBanner(id) {
  const banner = await Banner.findById(requireId(id, 'Banner'));
  if (!banner) throw new HttpError(404, 'Banner not found');
  return banner;
}

router.get('/', (_req, res) => respond(res));

router.post('/', upload.single('image'), async (req, res) => {
  await saveBanner(new Banner(), req);
  await respond(res, 201);
});

router.put('/:id', upload.single('image'), async (req, res) => {
  await saveBanner(await findBanner(req.params.id), req);
  await respond(res);
});

/** Shows or hides a banner in the customer app. */
router.patch('/:id', async (req, res) => {
  if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Invalid request');
  const banner = await findBanner(req.params.id);
  banner.active = req.body.active;
  await banner.save();
  await respond(res);
});

router.delete('/:id', async (req, res) => {
  const banner = await findBanner(req.params.id);
  await banner.deleteOne();
  await removeFile(banner.image);
  await respond(res);
});

module.exports = router;
