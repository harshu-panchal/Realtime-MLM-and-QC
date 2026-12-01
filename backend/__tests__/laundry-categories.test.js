import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockCategoryCreate = jest.fn();
const mockCategoryFindByIdAndUpdate = jest.fn();
const mockCategoryFindById = jest.fn();
const mockCategoryFind = jest.fn();
const mockCategoryFindByIdAndDelete = jest.fn();
const mockCategoryFindOne = jest.fn();
const mockCategoryExists = jest.fn();
const mockCategoryCountDocuments = jest.fn();
const mockProductAggregate = jest.fn();

const mockLaundryFind = jest.fn();
const mockLaundryFindOne = jest.fn();
const mockLaundryFindOneAndUpdate = jest.fn();
const mockLaundryDeleteOne = jest.fn();
const mockLaundryDeleteMany = jest.fn();

const mockInvalidate = jest.fn().mockResolvedValue(undefined);
const mockInvalidateCategoryName = jest.fn().mockResolvedValue(undefined);

jest.unstable_mockModule("../app/models/category.js", () => ({
  default: {
    schema: { path: () => ({ defaultValue: "both" }) },
    create: mockCategoryCreate,
    findByIdAndUpdate: mockCategoryFindByIdAndUpdate,
    findById: mockCategoryFindById,
    find: mockCategoryFind,
    findByIdAndDelete: mockCategoryFindByIdAndDelete,
    findOne: mockCategoryFindOne,
    exists: mockCategoryExists,
    countDocuments: mockCategoryCountDocuments,
  },
}));

jest.unstable_mockModule("../app/models/product.js", () => ({
  default: {
    aggregate: mockProductAggregate,
  },
}));

jest.unstable_mockModule("../app/models/laundryCategory.js", () => ({
  LAUNDRY_PRICING_UNITS: ["per_piece", "per_kg", "per_pair", "flat"],
  default: {
    find: mockLaundryFind,
    findOne: mockLaundryFindOne,
    findOneAndUpdate: mockLaundryFindOneAndUpdate,
    deleteOne: mockLaundryDeleteOne,
    deleteMany: mockLaundryDeleteMany,
  },
}));

jest.unstable_mockModule("../app/services/cacheService.js", () => ({
  buildKey: (...parts) => `cache:${parts.join(":")}`,
  getOrSet: async (_key, fn) => fn(),
  getTTL: () => 60,
  invalidate: mockInvalidate,
}));

jest.unstable_mockModule("../app/services/entityNameCache.js", () => ({
  invalidateCategoryName: mockInvalidateCategoryName,
}));

const {
  parseLaundryFields,
  syncLaundryCategoryForCategory,
  attachLaundryFields,
} = await import("../app/services/laundryCategoryService.js");

const {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} = await import("../app/controller/categoryController.js");

const {
  buildLaundryTree,
  getLaundryCategories,
} = await import("../app/controller/laundryCategoryController.js");

function makeRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("Laundry categories service and controllers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProductAggregate.mockResolvedValue([]);
    mockCategoryExists.mockResolvedValue(false);
    mockCategoryFindOne.mockReturnValue({ lean: async () => null });
    mockLaundryFind.mockReturnValue({
      select: () => ({ lean: async () => [] }),
      sort: () => ({ lean: async () => [] }),
    });
  });

  test("parseLaundryFields normalizes valid values and omits missing keys", () => {
    expect(parseLaundryFields({ price: "49.5", pricingUnit: "per_kg", turnaroundTime: " 24 hrs " })).toEqual({
      price: 49.5,
      pricingUnit: "per_kg",
      turnaroundTime: "24 hrs",
    });

    expect(parseLaundryFields({ price: "-10", pricingUnit: "invalid" })).toEqual({
      price: 0,
    });

    expect(parseLaundryFields({ name: "Wash" })).toEqual({});
  });

  test("syncLaundryCategoryForCategory upserts for laundry and deletes for non-laundry", async () => {
    const catId = new mongoose.Types.ObjectId();
    mockLaundryFindOneAndUpdate.mockResolvedValue({ _id: "lc-1", categoryId: catId, price: 60, pricingUnit: "per_kg" });

    await syncLaundryCategoryForCategory(
      {
        _id: catId,
        type: "header",
        name: "Wash & Fold",
        slug: "wash-fold",
        description: "Everyday laundry",
        status: "active",
        businessType: "laundry",
        sortOrder: 1,
      },
      { price: 60, pricingUnit: "per_kg", turnaroundTime: "24 hrs" },
    );

    expect(mockLaundryFindOneAndUpdate).toHaveBeenCalledWith(
      { categoryId: catId },
      expect.objectContaining({
        $set: expect.objectContaining({
          name: "Wash & Fold",
          price: 60,
          pricingUnit: "per_kg",
          turnaroundTime: "24 hrs",
        }),
      }),
      expect.objectContaining({ upsert: true }),
    );

    await syncLaundryCategoryForCategory({ _id: catId, businessType: "quick_commerce" });
    expect(mockLaundryDeleteOne).toHaveBeenCalledWith({ categoryId: catId });
  });

  test("attachLaundryFields enriches nested laundry tree nodes only", async () => {
    const headerId = new mongoose.Types.ObjectId();
    const childId = new mongoose.Types.ObjectId();
    const nonLaundryId = new mongoose.Types.ObjectId();

    mockLaundryFind.mockReturnValueOnce({
      select: () => ({
        lean: async () => [
          { _id: "lc-h", categoryId: headerId, price: 80, pricingUnit: "per_kg", turnaroundTime: "24 hrs" },
          { _id: "lc-c", categoryId: childId, price: 25, pricingUnit: "per_piece", turnaroundTime: "" },
        ],
      }),
    });

    const tree = [
      {
        _id: headerId,
        name: "Wash",
        businessType: "laundry",
        children: [{ _id: childId, name: "Shirt", businessType: "laundry", children: [] }],
      },
      { _id: nonLaundryId, name: "Grocery", businessType: "both", children: [] },
    ];

    await attachLaundryFields(tree);

    expect(tree[0].price).toBe(80);
    expect(tree[0].pricingUnit).toBe("per_kg");
    expect(tree[0].children[0].price).toBe(25);
    expect(tree[1].price).toBeUndefined();
  });

  test("getCategories isolates businessType=laundry from 'both'", async () => {
    const findChain = {
      sort: () => ({
        lean: async () => [],
      }),
    };
    mockCategoryFind.mockReturnValueOnce(findChain);

    const req = { query: { businessType: "laundry" } };
    const res = makeRes();
    await getCategories(req, res);

    expect(mockCategoryFind).toHaveBeenCalledWith({ businessType: "laundry" });
    expect(res.statusCode).toBe(200);
  });

  test("createCategory with businessType=laundry creates Category and syncs LaundryCategory", async () => {
    const createdId = new mongoose.Types.ObjectId();
    mockCategoryCreate.mockResolvedValue({
      _id: createdId,
      name: "Dry Clean",
      slug: "dry-clean",
      type: "header",
      businessType: "laundry",
      status: "active",
      sortOrder: 1,
      toObject() {
        return {
          _id: this._id,
          name: this.name,
          slug: this.slug,
          type: this.type,
          businessType: this.businessType,
          status: this.status,
          sortOrder: this.sortOrder,
        };
      },
    });
    mockLaundryFindOneAndUpdate.mockResolvedValue({
      _id: "lc-dry",
      categoryId: createdId,
      price: 120,
      pricingUnit: "per_piece",
      turnaroundTime: "48 hrs",
    });

    const req = {
      body: {
        name: "Dry Clean",
        slug: "dry-clean",
        type: "header",
        businessType: "laundry",
        price: "120",
        pricingUnit: "per_piece",
        turnaroundTime: "48 hrs",
      },
    };
    const res = makeRes();
    await createCategory(req, res);

    expect(mockCategoryFindOne).toHaveBeenCalledWith(
      expect.objectContaining({ businessType: "laundry" }),
    );
    expect(res.statusCode).toBe(201);
    expect(res.body.result.price).toBe(120);
    expect(res.body.result.pricingUnit).toBe("per_piece");
  });

  test("updateCategory & deleteCategory sync and clean up LaundryCategory", async () => {
    const id = new mongoose.Types.ObjectId().toString();
    mockCategoryFindById.mockReturnValueOnce({
      select: () => ({
        lean: async () => ({ type: "header", parentId: null, businessType: "laundry" }),
      }),
    });
    mockCategoryFindByIdAndUpdate.mockResolvedValue({
      _id: id,
      name: "Steam Iron",
      slug: "steam-iron",
      type: "header",
      businessType: "laundry",
      status: "active",
    });
    mockLaundryFindOneAndUpdate.mockResolvedValue({
      _id: "lc-iron",
      categoryId: id,
      price: 15,
      pricingUnit: "per_piece",
    });

    const resUpdate = makeRes();
    await updateCategory(
      { params: { id }, body: { name: "Steam Iron", businessType: "laundry", price: "15" } },
      resUpdate,
    );
    expect(resUpdate.statusCode).toBe(200);
    expect(mockLaundryFindOneAndUpdate).toHaveBeenCalled();

    mockCategoryFind.mockResolvedValueOnce([]);
    mockCategoryFindByIdAndDelete.mockResolvedValueOnce({ _id: id, businessType: "laundry" });
    const resDelete = makeRes();
    await deleteCategory({ params: { id } }, resDelete);
    expect(resDelete.statusCode).toBe(200);
    expect(mockLaundryDeleteMany).toHaveBeenCalledWith({ categoryId: { $in: [id] } });
  });

  test("buildLaundryTree nests header -> category -> subcategory sorted by sortOrder", () => {
    const h1 = new mongoose.Types.ObjectId();
    const c1 = new mongoose.Types.ObjectId();
    const c2 = new mongoose.Types.ObjectId();
    const s1 = new mongoose.Types.ObjectId();

    const tree = buildLaundryTree([
      { _id: "lc-c2", categoryId: c2, parentId: h1, type: "category", name: "B-Item", sortOrder: 2, price: 30 },
      { _id: "lc-c1", categoryId: c1, parentId: h1, type: "category", name: "A-Item", sortOrder: 1, price: 20 },
      { _id: "lc-s1", categoryId: s1, parentId: c1, type: "subcategory", name: "Sub", sortOrder: 1, price: 10 },
      { _id: "lc-h1", categoryId: h1, parentId: null, type: "header", name: "Wash", sortOrder: 1, price: 50 },
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("Wash");
    expect(tree[0].children.map((c) => c.name)).toEqual(["A-Item", "B-Item"]);
    expect(tree[0].children[0].children[0].name).toBe("Sub");
  });

  test("getLaundryCategories scopes public route to active status only", async () => {
    mockLaundryFind.mockReturnValueOnce({
      sort: () => ({
        lean: async () => [],
      }),
    });

    const res = makeRes();
    await getLaundryCategories(
      { baseUrl: "/api/laundry-categories", query: { tree: "true" } },
      res,
    );

    expect(mockLaundryFind).toHaveBeenCalledWith({ status: "active" });
    expect(res.statusCode).toBe(200);
  });
});
