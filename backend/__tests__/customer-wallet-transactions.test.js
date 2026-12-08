import { jest } from "@jest/globals";

const mockTransactionFind = jest.fn();
const mockLedgerEntryFind = jest.fn();
const mockOrderFind = jest.fn();
const mockOrderCountDocuments = jest.fn();

jest.unstable_mockModule("../app/models/transaction.js", () => ({
  default: {
    find: mockTransactionFind,
  },
}));

jest.unstable_mockModule("../app/models/ledgerEntry.js", () => ({
  default: {
    find: mockLedgerEntryFind,
  },
}));

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    find: mockOrderFind,
    countDocuments: mockOrderCountDocuments,
  },
}));

const { getCustomerTransactions } = await import("../app/controller/customerAuthController.js");
const { getCustomerOrders } = await import("../app/services/orderQueryService.js");

function makeChain(result) {
  return {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(result),
  };
}

function makeRes() {
  return {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    },
  };
}

describe("customer wallet transactions and order channels", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("getCustomerTransactions tags quick/ecom channels, fixes credit signs, and deduplicates ledger rows", async () => {
    const t1 = new Date("2026-12-08T10:00:00Z");
    const t2 = new Date("2026-12-08T09:00:00Z");
    const t3 = new Date("2026-12-08T08:00:00Z");

    mockTransactionFind.mockReturnValue(
      makeChain([
        {
          _id: "tx1",
          type: "Bonus",
          amount: 100,
          reference: "MLM-1",
          createdAt: t1,
        },
        {
          _id: "tx2",
          type: "Wallet Payment",
          amount: -250,
          reference: "WLT-CHOUT-CHK1",
          meta: { checkoutGroupId: "CHK1" },
          createdAt: t2,
        },
      ]),
    );

    mockLedgerEntryFind.mockReturnValue(
      makeChain([
        {
          _id: "led-dup",
          type: "WALLET_PAYMENT",
          direction: "DEBIT",
          amount: 250,
          reference: "WLT-CHOUT-CHK1",
          metadata: { checkoutGroupId: "CHK1" },
          createdAt: t2,
        },
        {
          _id: "led-ref",
          type: "WALLET_REFUND",
          direction: "CREDIT",
          amount: 120,
          reference: "REF-ECOM-1",
          orderId: { orderId: "ORD-E-9", businessType: "ecommerce", seller: { businessType: "ecommerce" } },
          createdAt: t3,
        },
      ]),
    );

    mockOrderFind.mockReturnValue(
      makeChain([
        {
          checkoutGroupId: "CHK1",
          businessType: "quick_commerce",
          seller: { businessType: "quick_commerce" },
        },
      ]),
    );

    const req = { user: { id: "64b000000000000000000001" }, query: {} };
    const res = makeRes();
    await getCustomerTransactions(req, res);

    expect(res.statusCode).toBe(200);
    const items = res.payload?.result?.items;
    expect(items).toHaveLength(3);

    expect(items[0]).toMatchObject({ type: "credit", txType: "Bonus", amount: 100, channel: null });
    expect(items[1]).toMatchObject({ type: "debit", txType: "Wallet Payment", amount: 250, channel: "quick", checkoutGroupId: "CHK1" });
    expect(items[2]).toMatchObject({ type: "credit", txType: "WALLET_REFUND", amount: 120, channel: "ecom", orderId: "ORD-E-9" });
  });

  test("getCustomerOrders selects businessType and paymentBreakdown and populates seller businessType", async () => {
    const chain = makeChain([{ _id: "o1", orderId: "ORD-1", businessType: "ecommerce" }]);
    mockOrderFind.mockReturnValue(chain);
    mockOrderCountDocuments.mockResolvedValue(1);

    const result = await getCustomerOrders("64b000000000000000000002", { page: 1, limit: 20, skip: 0 });
    expect(chain.select).toHaveBeenCalledWith(expect.stringContaining("businessType"));
    expect(chain.select).toHaveBeenCalledWith(expect.stringContaining("paymentBreakdown"));
    expect(chain.populate).toHaveBeenCalledWith("seller", "shopName businessType");
    expect(result.items).toHaveLength(1);
  });
});
