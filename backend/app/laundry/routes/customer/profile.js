import express from 'express';
import mongoose from 'mongoose';
import { HttpError, text } from '../../utils/http.js';
import { readPoint } from '../../services/location.js';
import { activeZones, placeIn } from '../../services/zones.js';

const MAX_ADDRESSES = 10;
// The app shrinks the picture first; this also keeps it inside the body limit.
const MAX_PHOTO_LENGTH = 80_000;
// The one address that follows the customer's phone.
const CURRENT_LABEL = 'Current location';

const router = express.Router();

const view = (customer) => ({
  name: customer.name,
  phone: customer.phone,
  photo: customer.photo || '',
  referralCode: customer.referralCode,
  addresses: customer.addresses.map(({ id, label, line, area, location }) => ({
    id,
    label,
    line,
    area,
    location: location?.lat === undefined ? null : { lat: location.lat, lng: location.lng },
  })),
  defaultAddressId: String(customer.defaultAddress ?? customer.addresses[0]?._id ?? ''),
  currentLocation:
    customer.currentLocation?.lat === undefined
      ? null
      : {
          lat: customer.currentLocation.lat,
          lng: customer.currentLocation.lng,
          line: customer.currentLocation.line ?? '',
          area: customer.currentLocation.area ?? '',
          at: customer.currentLocation.at ?? null,
        },
});

const respond = (req, res) => res.json({ customer: view(req.customer) });

function field(value, label, max) {
  const result = text(value);
  if (!result || result.length > max) {
    throw new HttpError(400, `Enter the ${label} (up to ${max} characters)`);
  }
  return result;
}

router.get('/', respond);

router.patch('/', async (req, res) => {
  const name = text(req.body?.name);
  if (name.length < 2 || name.length > 40) throw new HttpError(400, 'Enter your name');
  req.customer.name = name;
  await req.customer.save();
  respond(req, res);
});

/** Sets the profile photo; an empty value removes it. */
router.put('/photo', async (req, res) => {
  const photo = req.body?.photo;
  const valid =
    photo === '' ||
    (typeof photo === 'string' &&
      photo.length <= MAX_PHOTO_LENGTH &&
      /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo));
  if (!valid) throw new HttpError(400, 'Choose a JPG, PNG or WEBP photo');
  req.customer.photo = photo;
  await req.customer.save();
  respond(req, res);
});

router.post('/addresses', async (req, res) => {
  if (req.customer.addresses.length >= MAX_ADDRESSES) {
    throw new HttpError(409, `You can save up to ${MAX_ADDRESSES} addresses`);
  }
  const { lat, lng } = req.body?.location ?? {};
  req.customer.addresses.push({
    label: field(req.body?.label, 'name', 20),
    line: field(req.body?.line, 'address', 200),
    area: field(req.body?.area, 'area', 30),
    location: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined,
  });
  await req.customer.save();
  respond(req, res);
});

/** Saves where the customer is now on their account and as their "Current location" address. */
router.post('/addresses/current', async (req, res) => {
  const point = readPoint(req.body?.location);
  const line = field(req.body?.line, 'address', 200);
  const area = field(req.body?.area, 'area', 30);
  const { addresses } = req.customer;

  req.customer.currentLocation = { ...point, line, area, at: new Date() };

  let address = addresses.find((a) => a.label === CURRENT_LABEL);
  if (!address && addresses.length < MAX_ADDRESSES) {
    address = addresses.create({ label: CURRENT_LABEL, line, area });
    addresses.push(address);
  }
  if (address) {
    address.set({ line, area, location: { lat: point.lat, lng: point.lng } });
    if (!req.customer.defaultAddress) req.customer.defaultAddress = address._id;
  }

  const zones = await activeZones();
  const { zone, outside } = placeIn(zones, point);

  await req.customer.save();
  res.json({
    customer: view(req.customer),
    addressId: address?.id ?? null,
    inUse: zones.length > 0,
    zone: zone?.name ?? null,
    outside,
  });
});

router.put('/addresses/default', async (req, res) => {
  const id = req.body?.id;
  if (!mongoose.isValidObjectId(id) || !req.customer.addresses.id(id)) {
    throw new HttpError(404, 'Address not found');
  }
  req.customer.defaultAddress = id;
  await req.customer.save();
  respond(req, res);
});

export default router;
