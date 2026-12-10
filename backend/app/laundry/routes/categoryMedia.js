/** Public image routes for centralized Category and Subcategory icons/images. */
import express from 'express';
import { Category } from '../models/Category.js';
import { Subcategory } from '../models/Subcategory.js';
import { uploadRoot } from '../utils/files.js';
import { requireId } from '../utils/query.js';
import { HttpError } from '../utils/http.js';

function sendPublicImage(res, next, relativePath) {
  if (!relativePath) throw new HttpError(404, 'The picture is not available');
  res.sendFile(
    relativePath,
    {
      root: uploadRoot(),
      dotfiles: 'deny',
      maxAge: '7d',
      headers: { 'X-Content-Type-Options': 'nosniff' },
    },
    (err) => {
      if (err && !res.headersSent) next(new HttpError(404, 'The picture is not available'));
    },
  );
}

const categoryMediaRouter = express.Router();
categoryMediaRouter.get('/:id/image', async (req, res, next) => {
  const category = await Category.findById(requireId(req.params.id, 'Category'));
  sendPublicImage(res, next, category?.image);
});

const subcategoryMediaRouter = express.Router();
subcategoryMediaRouter.get('/:id/image', async (req, res, next) => {
  const subcategory = await Subcategory.findById(requireId(req.params.id, 'Subcategory'));
  sendPublicImage(res, next, subcategory?.image);
});

export { categoryMediaRouter, subcategoryMediaRouter };
