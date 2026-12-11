import express from 'express';
import { Zone } from '../../models/Zone.js';
import { Driver } from '../../models/Driver.js';
import { getSettings } from '../../models/Settings.js';
import { hasPoint, readShop } from '../../services/distance.js';
import { contains } from '../../services/zones.js';
import { FRESH_MS } from '../../services/location.js';
import { requireId } from '../../utils/query.js';
import { HttpError, text, parseWholeNumber } from '../../utils/http.js';

const MIN_POINTS = 3;
const MAX_POINTS = 200;
const MAX_ZONES = 100;

const router = express.Router();

const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';

function readName(value) {
  const name = text(value);
  if (name.length < 2 || name.length > 40) {
    throw new HttpError(400, 'Enter a zone name (2 to 40 characters)');
  }
  return name;
}

function readBoundary(input) {
  if (!Array.isArray(input) || input.length < MIN_POINTS || input.length > MAX_POINTS) {
    throw new HttpError(400, `Draw the zone on the map with ${MIN_POINTS} to ${MAX_POINTS} points`);
  }
  return input.map((point) => {
    const lat = Number(point?.lat);
    const lng = Number(point?.lng);
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) {
      throw new HttpError(400, 'The zone outline has an invalid point');
    }
    return { lat, lng };
  });
}

/** An optional whole number of rupees; empty means "same as general". */
const amount = (value, label, max) =>
  isBlank(value) ? null : parseWholeNumber(value, { label, min: 0, max });

/** An optional rate per km; 0 would stop drivers being assigned, so it is refused. */
function rate(value, label) {
  if (isBlank(value)) return null;
  const number = Math.round(Number(value) * 100) / 100;
  if (!(number > 0 && number <= 1000)) {
    throw new HttpError(400, `${label} must be more than 0 and up to 1000, or left empty`);
  }
  return number;
}

async function readZone(body) {
  const { slots } = await getSettings();
  const known = new Set(slots.map((slot) => slot.id));
  const chosen = Array.isArray(body.slots) ? [...new Set(body.slots)] : [];
  if (chosen.some((id) => !known.has(id))) throw new HttpError(400, 'Choose pickup times from the list');

  let shop = null;
  if (body.shop) {
    shop = readShop(body.shop);
    if (!hasPoint(shop)) throw new HttpError(400, "Set the zone's shop location on the map");
  }
  if (typeof body.active !== 'boolean') throw new HttpError(400, 'Invalid request');

  return {
    name: readName(body.name),
    active: body.active,
    boundary: readBoundary(body.boundary),
    deliveryFee: null,
    minOrder: amount(body.minOrder, 'Minimum order', 100000),
    pickupPerKm: rate(body.pickupPerKm, 'Pickup rate per km'),
    deliveryPerKm: rate(body.deliveryPerKm, 'Delivery rate per km'),
    shop,
    slots: chosen,
  };
}

/** Names are compared without regard to capitals. */
async function assertNewName(name, id) {
  const clash = await Zone.findOne({ name, _id: { $ne: id } }).collation({ locale: 'en', strength: 2 });
  if (clash) throw new HttpError(409, 'A zone with this name already exists');
}

async function respond(res, status = 200) {
  const [zones, drivers, settings] = await Promise.all([
    Zone.find().sort({ name: 1 }),
    Driver.find({
      status: 'approved',
      online: true,
      'location.at': { $gt: new Date(Date.now() - FRESH_MS) },
    }).select('name location'),
    getSettings(),
  ]);
  const { billing, orderRules, slots } = settings.toObject();

  res.status(status).json({
    zones: zones.map((zone) => ({
      ...zone.toObject(),
      _id: undefined,
      __v: undefined,
      id: zone.id,
      driversNow: drivers.filter((d) => contains(zone.boundary, d.location)).map((d) => d.name),
    })),
    // What a zone follows where it has no value of its own.
    general: {
      deliveryFee: 0,
      minOrder: orderRules.minOrder,
      pickupPerKm: billing.driver.pickupPerKm,
      deliveryPerKm: billing.driver.deliveryPerKm,
      shop: hasPoint(billing.shop) ? billing.shop : null,
      slots: slots.map(({ id, label, open }) => ({ id, label, open })),
    },
  });
}

router.get('/', (_req, res) => respond(res));

router.post('/', async (req, res) => {
  const zone = await readZone(req.body ?? {});
  if ((await Zone.countDocuments()) >= MAX_ZONES) {
    throw new HttpError(409, `You can have up to ${MAX_ZONES} zones`);
  }
  await assertNewName(zone.name);
  await Zone.create(zone);
  await respond(res, 201);
});

router.put('/:id', async (req, res) => {
  const id = requireId(req.params.id, 'Zone');
  const changes = await readZone(req.body ?? {});
  await assertNewName(changes.name, id);
  if (!(await Zone.findByIdAndUpdate(id, changes))) throw new HttpError(404, 'Zone not found');
  await respond(res);
});

router.delete('/:id', async (req, res) => {
  const id = requireId(req.params.id, 'Zone');
  if (!(await Zone.findByIdAndDelete(id))) throw new HttpError(404, 'Zone not found');
  // Its orders keep the name, and from now on follow the general rules.
  await respond(res);
});

export default router;
