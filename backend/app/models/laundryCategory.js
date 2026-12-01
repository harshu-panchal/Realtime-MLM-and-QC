import mongoose from "mongoose";

export const LAUNDRY_PRICING_UNITS = Object.freeze([
  "per_piece",
  "per_kg",
  "per_pair",
  "flat",
]);

const laundryCategorySchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    type: {
      type: String,
      enum: ["header", "category", "subcategory"],
      default: "header",
    },
    name: {
      type: String,
      required: [true, "Laundry category name is required"],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, "URL slug is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    image: {
      type: String,
      default: "",
    },
    iconId: {
      type: String,
      trim: true,
      default: "",
    },
    price: {
      type: Number,
      default: 0,
      min: 0,
    },
    pricingUnit: {
      type: String,
      enum: LAUNDRY_PRICING_UNITS,
      default: "per_piece",
    },
    turnaroundTime: {
      type: String,
      trim: true,
      default: "",
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

laundryCategorySchema.index({ categoryId: 1 }, { unique: true, sparse: true });
laundryCategorySchema.index({ status: 1, type: 1, sortOrder: 1 });
laundryCategorySchema.index({ parentId: 1, status: 1 });

export default mongoose.model("LaundryCategory", laundryCategorySchema);
