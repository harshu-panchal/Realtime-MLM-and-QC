/** Public routes: the customer app reads banners without signing in. */
const express = require('express');
const { Banner } = require('../models/Banner');
const { UPLOAD_ROOT } = require('../utils/files');
const { requireId } = require('../utils/query');
const { HttpError } = require('../utils/http');

const router = express.Router();

router.get('/', async (_req, res) => {
  const banners = await Banner.find({ active: true }).sort({ _id: 1 });
  res.json({ banners: banners.map((banner) => banner.toClient()) });
});

router.get('/:id/image', async (req, res, next) => {
  const banner = await Banner.findById(requireId(req.params.id, 'Banner'));
  if (!banner?.image) throw new HttpError(404, 'The picture is not available');

  res.sendFile(
    banner.image,
    {
      // `root` keeps the path inside the upload folder.
      root: UPLOAD_ROOT,
      dotfiles: 'deny',
      maxAge: '7d',
      headers: { 'X-Content-Type-Options': 'nosniff' },
    },
    (err) => {
      if (err && !res.headersSent) next(new HttpError(404, 'The picture is not available'));
    },
  );
});

module.exports = router;
