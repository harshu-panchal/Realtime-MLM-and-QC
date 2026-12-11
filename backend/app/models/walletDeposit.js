import mongoose from "mongoose";

/**
 * Wallet deposit request: a customer / seller / rider transfers money to the
 * company bank account, uploads the receipt and enters the UTR. The request
 * stays PENDING until admin checks the company bank account and approves or
 * rejects it. On approval the wallet is credited once (Transaction reference
 * `DEP-<id>` is unique, so a retry can never credit twice).
 *
 * Amounts are integer paise.
 */
export const DEPOSIT_OWNER_TYPES = ["CUSTOMER", "SELLER", "DELIVERY_PARTNER"];
export const DEPOSIT_STATUS = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
};

const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ["SUBMITTED", "APPROVED", "REJECTED"], required: true },
    by: { type: mongoose.Schema.Types.ObjectId, default: null },
    byRole: { type: String, default: "" },
    note: { type: String, trim: true, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const walletDepositSchema = new mongoose.Schema(
  {
    depositId: { type: String, required: true, unique: true },
    ownerType: { type: String, enum: DEPOSIT_OWNER_TYPES, required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    amountPaise: {
      type: Number,
      required: true,
      min: 100,
      validate: { validator: Number.isInteger, message: "Amount must be whole paise" },
    },
    utr: { type: String, required: true, trim: true, uppercase: true },
    // Set while the request is PENDING or APPROVED; removed on rejection so
    // the same UTR can be submitted again only after a rejection.
    utrLock: { type: String, default: undefined },
    receipt: {
      storage: { type: String, enum: ["local", "cloudinary"], required: true },
      key: { type: String, required: true },
      mimeType: { type: String, required: true },
      size: { type: Number, default: 0 },
    },
    status: {
      type: String,
      enum: Object.values(DEPOSIT_STATUS),
      default: DEPOSIT_STATUS.PENDING,
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    reviewedAt: { type: Date, default: null },
    adminNote: { type: String, trim: true, default: "" },
    creditReference: { type: String, default: "" },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

walletDepositSchema.index(
  { utrLock: 1 },
  { unique: true, partialFilterExpression: { utrLock: { $type: "string" } }, name: "uniq_active_deposit_utr" },
);
walletDepositSchema.index({ ownerType: 1, ownerId: 1, createdAt: -1 });
walletDepositSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model("WalletDeposit", walletDepositSchema);
