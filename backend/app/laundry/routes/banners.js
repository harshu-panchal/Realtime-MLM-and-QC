/** Public routes: the customer app reads banners without signing in. */
import express from 'express';
import { Banner } from '../models/Banner.js';
import { uploadRoot } from '../utils/files.js';
import { requireId } from '../utils/query.js';
import { HttpError } from '../utils/http.js';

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
      root: uploadRoot(),
      dotfiles: 'deny',
      maxAge: '7d',
      headers: { 'X-Content-Type-Options': 'nosniff' },
    },
    (err) => {
      if (err && !res.headersSent) next(new HttpError(404, 'The picture is not available'));
    },
  );
});

export default router;
