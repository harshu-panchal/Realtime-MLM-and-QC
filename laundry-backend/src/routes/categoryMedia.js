/** Public image routes for centralized Category and Subcategory icons/images. */
const express = require('express');
const { Category } = require('../models/Category');
const { Subcategory } = require('../models/Subcategory');
const { UPLOAD_ROOT } = require('../utils/files');
const { requireId } = require('../utils/query');
const { HttpError } = require('../utils/http');

function sendPublicImage(res, next, relativePath) {
  if (!relativePath) throw new HttpError(404, 'The picture is not available');
  res.sendFile(
    relativePath,
    {
      root: UPLOAD_ROOT,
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

module.exports = { categoryMediaRouter, subcategoryMediaRouter };
