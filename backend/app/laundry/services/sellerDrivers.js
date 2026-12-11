/**
 * A seller's own drivers. A seller can only invite a phone number; the driver
 * proves the number by OTP login, accepts the invitation, and an admin verifies
 * their documents. A seller never creates or verifies a driver account.
 */
import mongoose from 'mongoose';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { Driver, VEHICLE_TYPES } from '../models/Driver.js';
import { Job } from '../models/Job.js';
import { Zone } from '../models/Zone.js';
import { getSettings } from '../models/Settings.js';
import { OPEN_JOB } from './orders.js';
import { notify } from './notifications.js';
import { HttpError, text, parsePhone } from '../utils/http.js';

/** Whether the seller has to wait for admin approval before using a driver. */
const isUsable = (link, driver) => link.status === 'active' && driver?.status === 'approved';

async function readZones(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new HttpError(400, 'Choose valid zones');
  const ids = [...new Set(value.map(String))];
  if (!ids.every((id) => mongoose.isValidObjectId(id))) throw new HttpError(400, 'Choose valid zones');
  const found = await Zone.countDocuments({ _id: { $in: ids }, active: true });
  if (found !== ids.length) throw new HttpError(400, 'Choose valid zones');
  return ids;
}

function readVehicle(body) {
  const type = text(body?.vehicleType);
  if (type && !VEHICLE_TYPES.includes(type)) throw new HttpError(400, 'Choose a valid vehicle type');
  const plate = text(body?.vehiclePlate).toUpperCase();
  if (plate.length > 20) throw new HttpError(400, 'Enter a valid vehicle registration number');
  return { type, plate };
}

/** Sends an invitation, or revives one the driver declined or the seller removed. */
async function invite(shop, body) {
  const settings = await getSettings();
  if (!settings.assignment.personalDriversEnabled) {
    throw new HttpError(403, 'Personal drivers are switched off right now.');
  }
  if (shop.status !== 'approved') {
    throw new HttpError(403, 'You can add drivers once your shop is approved.');
  }

  const phone = parsePhone(body?.phone);
  const name = text(body?.name);
  if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Enter the driver’s full name');
  const email = text(body?.email).toLowerCase();
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Enter a valid email');
  const vehicle = readVehicle(body);
  const zones = await readZones(body?.zones);

  const driver = await Driver.findOne({ phone }).select('_id status');
  if (driver?.status === 'blocked') throw new HttpError(409, 'This driver cannot be added.');

  try {
    const link = await SellerDriverLink.create({
      shop: shop._id,
      phone,
      name,
      email,
      vehicle,
      zones,
      // Known driver: link now. Unknown number: the invitation waits for them to register.
      driver: driver?._id ?? null,
    });
    if (driver?._id) {
      await notify(
        'driver.invited',
        driver._id,
        { shopName: shop.name || shop.ownerName, tag: `invite:${link.id}` },
        settings.autoNotifications,
      ).catch(() => {});
    }
    return { link, existingDriver: Boolean(driver) };
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'This driver is already added or invited.');
    throw err;
  }
}

/** What a seller sees of each of their drivers. Nothing about unrelated drivers. */
async function listForShop(shopId) {
  const links = await SellerDriverLink.find({ shop: shopId, status: { $in: ['invited', 'active'] } }).sort({
    createdAt: -1,
  });
  const drivers = await Driver.find({ phone: { $in: links.map((l) => l.phone) } }).select(
    'name phone status online vehicle',
  );
  const byPhone = new Map(drivers.map((d) => [d.phone, d]));
  const open = await Job.aggregate([
    { $match: { driver: { $in: drivers.map((d) => d._id) }, status: { $in: OPEN_JOB } } },
    { $group: { _id: '$driver', count: { $sum: 1 } } },
  ]);
  const activeJobs = new Map(open.map((row) => [String(row._id), row.count]));

  return links.map((link) => {
    const driver = byPhone.get(link.phone);
    return {
      id: link.id,
      name: driver?.name ?? link.name,
      phone: link.phone,
      invitation: link.status === 'invited' ? 'pending' : 'accepted',
      registered: Boolean(driver),
      verification: driver ? driver.status : 'not_registered',
      usable: isUsable(link, driver),
      online: Boolean(driver?.online),
      activeBookings: driver ? (activeJobs.get(String(driver._id)) ?? 0) : 0,
      vehicle: { type: driver?.vehicle?.type ?? link.vehicle.type, plate: driver?.vehicle?.plate || link.vehicle.plate },
      zones: link.zones.map(String),
      invitedAt: link.invitedAt,
      acceptedAt: link.acceptedAt ?? null,
    };
  });
}

/** Ends the seller's claim. The driver account and past bookings are untouched. */
async function remove(shopId, linkId, by = 'seller') {
  if (!mongoose.isValidObjectId(linkId)) throw new HttpError(404, 'Driver not found');
  const link = await SellerDriverLink.findOneAndUpdate(
    { _id: linkId, shop: shopId, status: { $in: ['invited', 'active'] } },
    { status: 'removed', endedAt: new Date(), endedBy: by },
    { returnDocument: 'after' },
  );
  if (!link) throw new HttpError(404, 'Driver not found');
  return link;
}

/** The driver's side: invitations waiting for an answer, and sellers already linked. */
async function listForDriver(driver) {
  const links = await SellerDriverLink.find({
    status: { $in: ['invited', 'active'] },
    $or: [{ driver: driver._id }, { phone: driver.phone }],
  })
    .populate('shop', 'name ownerName address')
    .sort({ createdAt: -1 });
  const view = (link) => ({
    id: link.id,
    status: link.status,
    shopName: link.shop?.name || link.shop?.ownerName || 'A laundry shop',
    shopAddress: link.shop?.address ?? '',
    invitedAt: link.invitedAt,
    acceptedAt: link.acceptedAt ?? null,
  });
  return {
    invitations: links.filter((l) => l.status === 'invited').map(view),
    sellers: links.filter((l) => l.status === 'active').map(view),
  };
}

/** Accepts or declines. Only the invited number's own account can answer. */
async function answer(driver, linkId, accept) {
  if (!mongoose.isValidObjectId(linkId)) throw new HttpError(404, 'Invitation not found');
  const now = new Date();
  const link = await SellerDriverLink.findOneAndUpdate(
    {
      _id: linkId,
      status: 'invited',
      phone: driver.phone,
      $or: [{ driver: null }, { driver: driver._id }],
    },
    accept
      ? { status: 'active', driver: driver._id, acceptedAt: now }
      : { status: 'declined', driver: driver._id, endedAt: now, endedBy: 'driver' },
    { returnDocument: 'after' },
  );
  if (!link) throw new HttpError(404, 'This invitation is no longer open');
  return link;
}

/** The driver leaves a seller. */
async function leave(driver, linkId) {
  if (!mongoose.isValidObjectId(linkId)) throw new HttpError(404, 'Seller not found');
  const link = await SellerDriverLink.findOneAndUpdate(
    { _id: linkId, driver: driver._id, status: 'active' },
    { status: 'removed', endedAt: new Date(), endedBy: 'driver' },
    { returnDocument: 'after' },
  );
  if (!link) throw new HttpError(404, 'Seller not found');
  return link;
}

/** Shop ids whose own driver this is, once the driver is approved. */
async function activeShopIds(driverId) {
  const links = await SellerDriverLink.find({ driver: driverId, status: 'active' }).select('shop');
  return links.map((l) => l.shop);
}

/** The link that makes `driverId` usable by `shopId`, or null. Used when assigning. */
async function activeLink(shopId, driverId) {
  return SellerDriverLink.findOne({ shop: shopId, driver: driverId, status: 'active' });
}

/**
 * Registration may be restricted to invited drivers. A number with a waiting
 * invitation can always register, so a seller's driver is never locked out.
 */
async function assertMayRegister(phone) {
  const settings = await getSettings();
  const { driverSelfRegistration, independentDriversEnabled } = settings.assignment;
  if (driverSelfRegistration && independentDriversEnabled) return;
  const invited = await SellerDriverLink.exists({ phone, status: 'invited' });
  if (!invited) throw new HttpError(403, 'Driver registration is by invitation only right now.');
}

export { invite, listForShop, remove, listForDriver, answer, leave, activeShopIds, activeLink, assertMayRegister, isUsable };
