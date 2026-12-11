import mongoose from 'mongoose';

const pointSchema = new mongoose.Schema({ lat: Number, lng: Number }, { _id: false });

// An area the business serves, drawn on the map. A setting left empty (null, or
// no slots) means the zone follows the general setting.
const zoneSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    // An inactive zone takes no new orders. Orders already in it keep its rules.
    active: { type: Boolean, default: true },
    boundary: [pointSchema],

    // Customer charges
    deliveryFee: { type: Number, default: null },
    minOrder: { type: Number, default: null },
    // Driver pay
    pickupPerKm: { type: Number, default: null },
    deliveryPerKm: { type: Number, default: null },
    // The branch that serves this zone, where trip distances start.
    shop: {
      type: new mongoose.Schema({ address: String, lat: Number, lng: Number }, { _id: false }),
      default: null,
    },
    // Ids of the pickup times offered here.
    slots: { type: [String], default: [] },
  },
  { timestamps: true },
);

export const Zone = mongoose.model('LaundryZone', zoneSchema, 'laundry_zones');
