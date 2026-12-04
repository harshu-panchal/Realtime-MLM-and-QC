/** Lets a signed-in app save or remove this device's notification token. */
const express = require('express');
const { PushToken } = require('../models/PushToken');
const { HttpError, text } = require('../utils/http');

/** `owner` reads the signed-in person's id from the request. */
function pushRouter(audience, owner) {
  const router = express.Router();

  const readToken = (req) => {
    const token = text(req.body?.token);
    if (token.length < 20 || token.length > 4096) throw new HttpError(400, 'Invalid notification token');
    return token;
  };

  router.post('/', async (req, res) => {
    // A phone that changes hands moves to the new person.
    await PushToken.updateOne({ token: readToken(req), audience }, { owner: owner(req) }, { upsert: true });
    res.status(204).end();
  });

  router.delete('/', async (req, res) => {
    await PushToken.deleteOne({ token: readToken(req), audience, owner: owner(req) });
    res.status(204).end();
  });

  return router;
}

module.exports = { pushRouter };
