import mongoose from 'mongoose';

/**
 * What a seller owes their own (personal) driver for one completed leg, by
 * the seller's own rate card (services/billing.sellerDriverPay, fixed on the
 * job as `job.pay` when the leg was assigned). The platform does not hold
 * this money for an online-paid leg until it settles it from the seller's
 * earning; for a COD leg the driver already holds the cash and remits the
 * rest to the seller, outside the app, then this is marked settled.
 */
const schema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShop', required: true, index: true },
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true, index: true },
  orderId: { type: String, required: true, index: true },
  job: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryJob', required: true, unique: true },
  leg: { type: String, enum: ['pickup', 'delivery'], required: true },
  amount: { type: Number, required: true },
  // How the customer paid this leg's order: decides how settlement happens
  // (the platform pays the driver out of the seller's earning for 'online',
  // the driver remits what is left after keeping this amount for 'cod').
  source: { type: String, enum: ['cod', 'online'], required: true },
  status: { type: String, enum: ['pending', 'settled'], default: 'pending', index: true },
  settledAt: { type: Date, default: null },
  // Set when an 'online' row is settled by being withheld from a ShopPayout
  // (services/shopEarnings.payShop); a 'cod' row instead points at the
  // DriverRemittance the driver used to hand the rest of the cash to the shop.
  shopPayout: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShopPayout', default: null },
});

export const SellerDriverPayout = mongoose.model('LaundrySellerDriverPayout', schema, 'laundry_sellerdriverpayouts');
