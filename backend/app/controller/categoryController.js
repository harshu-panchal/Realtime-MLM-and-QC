import Category from "../models/category.js";
import Product from "../models/product.js";
import handleResponse from "../utils/helper.js";
import getPagination from "../utils/pagination.js";
import { buildKey, getOrSet, getTTL, invalidate } from "../services/cacheService.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import mongoose from "mongoose";
import { invalidateCategoryName } from "../services/entityNameCache.js";
import { buildSearchRegex } from "../utils/regex.js";
import {
  attachLaundryFields,
  deleteLaundryCategoriesByCategoryIds,
  parseLaundryFields,
  syncLaundryCategoryForCategory,
} from "../services/laundryCategoryService.js";

const VALID_BUSINESS_TYPES = ["quick_commerce", "ecommerce", "laundry", "both"];

function buildBusinessTypeFilter(businessType) {
  if (businessType === "quick_commerce" || businessType === "ecommerce") {
    return { $in: [businessType, "both"] };
  }
  if (businessType === "laundry") {
    return "laundry";
  }
  return null;
}

function normalizeUrl(value) {
  if (!value || typeof value !== "string") return "";
  const normalized = value.trim();
  if (!normalized) return "";
  if (!/^https?:\/\//i.test(normalized)) {
    return "";
  }
  return normalized;
}

function categoryCacheKey({ tree = false, type = "all", businessType = "all" } = {}) {
  return buildKey(
    "catalog",
    "categories",
    `${tree ? "tree" : "flat"}:${type || "all"}:${businessType || "all"}`,
  );
}

function normalizeParentId(parentId) {
  if (!parentId) return null;
  const raw = String(parentId).trim();
  if (!raw || raw === "null" || raw === "undefined") return null;
  if (!mongoose.Types.ObjectId.isValid(raw)) return "__INVALID__";
  return raw;
}

async function validateParentForType(type, parentId) {
  if (type === "header") return true;
  if (!parentId) return false;

  try {
    const parent = await Category.findById(parentId).select("type").lean();
    if (!parent) return false;
    
    // Strict hierarchy check
    if (type === "category" && parent.type !== "header") return false;
    if (type === "subcategory" && parent.type !== "category") return false;
    
    return true;
  } catch (err) {
    return false;
  }
}

/* ===============================
   GET ALL CATEGORIES (Hierarchy)
 ================================ */
export const getCategories = async (req, res) => {
  try {
    const { flat, tree, type, businessType } = req.query;
    const btFilter = buildBusinessTypeFilter(businessType);

    if (tree === "true") {
      const headerQuery = { type: "header" };
      if (btFilter) {
        headerQuery.businessType = btFilter;
      }

      const cacheKey = categoryCacheKey({
        tree: true,
        type: "header",
        businessType: businessType || "all",
      });

      const categories = await getOrSet(
        cacheKey,
        async () => {
          const selectFields = "name slug description status image iconId type parentId headerColor headerFontColor headerIconColor sortOrder businessType";
          const childMatch = btFilter ? { businessType: btFilter } : {};

          const rawCategories = await Category.find(headerQuery)
            .select(selectFields)
            .populate({
              path: "children",
              match: childMatch,
              select: selectFields,
              options: { sort: { sortOrder: 1, name: 1 } },
              populate: {
                path: "children",
                match: childMatch,
                select: selectFields,
                options: { sort: { sortOrder: 1, name: 1 } },
              },
            })
            .sort({ sortOrder: 1, name: 1, _id: 1 })
            .lean();

          // Aggregate product counts
          const counts = await Product.aggregate([
            { $match: { status: "active", approvalStatus: "approved" } },
            { $group: { _id: "$categoryId", count: { $sum: 1 } } }
          ]);
          const countMap = {};
          counts.forEach(c => {
            if (c._id) countMap[c._id.toString()] = c.count;
          });

          // Helper to recursively set count
          const processCategory = (cat) => {
            const idStr = String(cat._id || cat.id);
            cat.productCount = countMap[idStr] || 0;
            if (cat.children && Array.isArray(cat.children)) {
              cat.children.forEach(processCategory);
            }
          };

          rawCategories.forEach(processCategory);
          await attachLaundryFields(rawCategories);
          return rawCategories;
        },
        getTTL("categories"),
      );
      return handleResponse(res, 200, "Category tree fetched", categories);
    }

    const pageParam = req.query.page;
    const limitParam = req.query.limit;
    if (pageParam != null || limitParam != null) {
      const { page, limit, skip } = getPagination(req, {
        defaultLimit: 25,
        maxLimit: 100,
      });
      const query = {};
      if (type === "header" || type === "category" || type === "subcategory") {
        query.type = type;
      }
      if (btFilter) {
        query.businessType = btFilter;
      }
      const search = (req.query.search || "").trim();
      const parentId = req.query.parentId || req.query.parentId; // Support both naming variants

      if (search) {
        // P3-5: same substring search; user input is now regex-escaped.
        const safe = buildSearchRegex(String(search), { anchored: false });
        query.$or = [
          { name: safe },
          { slug: safe },
        ];
      }
      
      if (parentId && parentId !== "all") {
        query.parentId = parentId;
      }

      const [items, total] = await Promise.all([
        Category.find(query).sort({ sortOrder: 1, name: 1 }).skip(skip).limit(limit).lean(),
        Category.countDocuments(query),
      ]);

      // Map counts for paginated items too
      const counts = await Product.aggregate([
        { $match: { status: "active", approvalStatus: "approved" } },
        { $group: { _id: "$categoryId", count: { $sum: 1 } } }
      ]);
      const countMap = {};
      counts.forEach(c => {
        if (c._id) countMap[c._id.toString()] = c.count;
      });

      items.forEach(cat => {
        const idStr = String(cat._id || cat.id);
        cat.productCount = countMap[idStr] || 0;
      });
      await attachLaundryFields(items);

      return handleResponse(res, 200, "Categories fetched successfully", {
        items,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      });
    }

    const query = {};
    if (type === "header" || type === "category" || type === "subcategory") {
      query.type = type;
    }
    if (btFilter) {
      query.businessType = btFilter;
    }
    const cacheKey = categoryCacheKey({
      tree: false,
      type: query.type || "all",
      businessType: businessType || "all",
    });
    const categories = await getOrSet(
      cacheKey,
      async () => {
        const rawCategories = await Category.find(query).sort({ sortOrder: 1, name: 1, _id: 1 }).lean();
        
        const counts = await Product.aggregate([
          { $match: { status: "active", approvalStatus: "approved" } },
          { $group: { _id: "$categoryId", count: { $sum: 1 } } }
        ]);
        const countMap = {};
        counts.forEach(c => {
          if (c._id) countMap[c._id.toString()] = c.count;
        });

        rawCategories.forEach(cat => {
          const idStr = String(cat._id || cat.id);
          cat.productCount = countMap[idStr] || 0;
        });
        await attachLaundryFields(rawCategories);

        return rawCategories;
      },
      getTTL("categories"),
    );
    return handleResponse(
      res,
      200,
      "Categories fetched successfully",
      categories,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   CREATE CATEGORY
 ================================ */
export const createCategory = async (req, res) => {
  try {
    const categoryData = {};
    const allowedKeys = ["name", "slug", "description", "type", "parentId", "status", "iconId", "headerColor", "headerFontColor", "headerIconColor", "adminCommission", "adminCommissionType", "adminCommissionValue", "handlingFees", "handlingFeeType", "handlingFeeValue", "sortOrder", "businessType"];
    
    // Strict Whitelisting and Sanitization
    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        const val = req.body[key];
        // Stripping objects {} that could cause cast errors in Mongoose
        if (val !== null && typeof val === "object" && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
           continue;
        }
        categoryData[key] = val;
      }
    }
    
    // Handle Images
    if (req.file) {
      try {
        const url = await uploadToCloudinary(req.file.buffer, "categories", {
          mimeType: req.file.mimetype,
          resourceType: "image",
        });
        categoryData.image = url;
      } catch (err) {
        console.error("Cloudinary upload failed for category:", err);
      }
    } else if (typeof req.body.image === 'string' && req.body.image.startsWith('http')) {
      categoryData.image = req.body.image;
    } else {
       // FORCED FIX: Ensure no phantom object remains
       delete categoryData.image; 
    }

    // Explicitly validate Parent ID hierarchy
    const normalizedParentId = normalizeParentId(categoryData.parentId);
    if (normalizedParentId === "__INVALID__") {
      return handleResponse(res, 400, "The Parent ID format is invalid");
    }
    categoryData.parentId = normalizedParentId;

    const type = String(categoryData.type || "").trim();
    if (!["header", "category", "subcategory"].includes(type)) {
      return handleResponse(res, 400, `The category type is invalid: ${type}`);
    }

    const parentOk = await validateParentForType(type, categoryData.parentId);
    if (!parentOk) {
      if (type === "category") return handleResponse(res, 400, "Level 2 Category must be linked to a Level 1 Header category");
      if (type === "subcategory") return handleResponse(res, 400, "Level 3 Subcategory must be linked to a Level 2 Category");
    }

    if (categoryData.businessType) {
      if (!VALID_BUSINESS_TYPES.includes(categoryData.businessType)) {
        categoryData.businessType = "both";
      }
    }

    // Same name is allowed for a different business type (e.g. "Grocery" in Quick Commerce
    // and in E-commerce). Only a real duplicate is blocked: same name + same level + same
    // parent + overlapping business type ("both" overlaps with quick_commerce & ecommerce,
    // while "laundry" is strictly isolated).
    const bt = categoryData.businessType || Category.schema?.path("businessType")?.defaultValue || "both";
    const nameText = String(categoryData.name || "").trim();
    if (nameText) {
      const escaped = nameText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const btDuplicateFilter =
        bt === "both"
          ? { businessType: { $in: ["quick_commerce", "ecommerce", "both"] } }
          : bt === "laundry"
            ? { businessType: "laundry" }
            : { businessType: { $in: [bt, "both"] } };
      const duplicate = await Category.findOne({
        type,
        parentId: categoryData.parentId || null,
        name: new RegExp(`^${escaped}$`, "i"),
        ...btDuplicateFilter,
      }).lean();
      if (duplicate) {
        return handleResponse(res, 400, `"${nameText}" already exists for this business type`);
      }
    }

    // URL slug must stay unique: if taken (by the same name in another business type),
    // add the business type to it, e.g. "grocery-ecommerce", then -2, -3 if needed.
    if (categoryData.slug && (await Category.exists({ slug: categoryData.slug }))) {
      const suffixMap = {
        ecommerce: "ecommerce",
        quick_commerce: "quick-commerce",
        laundry: "laundry",
        both: "all",
      };
      const suffix = suffixMap[bt] || "all";
      const base = `${categoryData.slug}-${suffix}`;
      let candidate = base;
      for (let i = 2; await Category.exists({ slug: candidate }); i += 1) {
        candidate = `${base}-${i}`;
      }
      categoryData.slug = candidate;
    }

    const category = await Category.create(categoryData);
    let responsePayload = category;
    if (category?.businessType === "laundry") {
      const laundryDoc = await syncLaundryCategoryForCategory(
        category,
        parseLaundryFields(req.body),
      );
      if (laundryDoc) {
        const plain = typeof category.toObject === "function" ? category.toObject() : { ...category };
        plain.price = laundryDoc.price ?? 0;
        plain.pricingUnit = laundryDoc.pricingUnit || "per_piece";
        plain.turnaroundTime = laundryDoc.turnaroundTime || "";
        plain.laundryCategoryId = laundryDoc._id;
        responsePayload = plain;
      }
    }

    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });

    return handleResponse(res, 201, "Category created successfully", responsePayload);
  } catch (error) {
    if (error.code === 11000) return handleResponse(res, 400, "Duplicate record found; Slug must be unique");
    if (error?.name === "ValidationError" || error?.name === "CastError") return handleResponse(res, 400, error.message);
    return handleResponse(res, 500, `Category operation failed: ${error.message}`);
  }
};

/* ===============================
   UPDATE CATEGORY
 ================================ */
export const updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(String(id || ""))) {
      return handleResponse(res, 400, "Invalid category ID");
    }

    const categoryData = {};
    const allowedKeys = ["name", "slug", "description", "type", "parentId", "status", "iconId", "headerColor", "headerFontColor", "headerIconColor", "adminCommission", "adminCommissionType", "adminCommissionValue", "handlingFees", "handlingFeeType", "handlingFeeValue", "sortOrder", "businessType"];
    
    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        const val = req.body[key];
        if (val !== null && typeof val === "object" && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
           continue;
        }
        categoryData[key] = val;
      }
    }

    if (req.file) {
      try {
        const url = await uploadToCloudinary(req.file.buffer, "categories", {
          mimeType: req.file.mimetype,
          resourceType: "image",
        });
        categoryData.image = url;
      } catch (err) {
        console.error("Cloudinary upload failed for category update:", err);
        return handleResponse(res, 400, `Image update failed: ${err.message}`);
      }
    } else if (typeof req.body.image === 'string' && req.body.image.startsWith('http')) {
      categoryData.image = req.body.image;
    } else if (req.body.image === "") {
        categoryData.image = "";
    } else {
        if (req.body.image && typeof req.body.image === 'object') delete categoryData.image;
    }

    const existing = await Category.findById(id).select("type parentId businessType").lean();
    if (!existing) return handleResponse(res, 404, "Category not found");

    const hasParentId = Object.prototype.hasOwnProperty.call(categoryData, "parentId");
    if (hasParentId) {
      const normalizedParentId = normalizeParentId(categoryData.parentId);
      if (normalizedParentId === "__INVALID__") return handleResponse(res, 400, "Invalid parentId format");
      categoryData.parentId = normalizedParentId;
    }

    const type = String(categoryData.type || existing.type || "").trim();
    const parentToValidate = hasParentId ? categoryData.parentId : existing.parentId;
    
    const parentOk = await validateParentForType(type, parentToValidate);
    if (!parentOk) {
      if (type === "category") return handleResponse(res, 400, "Level 2 Category must be linked to a Level 1 Header category");
      if (type === "subcategory") return handleResponse(res, 400, "Level 3 Subcategory must be linked to a Level 2 Category");
    }

    if (Object.prototype.hasOwnProperty.call(categoryData, "businessType")) {
      if (!VALID_BUSINESS_TYPES.includes(categoryData.businessType)) {
        delete categoryData.businessType;
      }
    }

    if (categoryData.slug) {
      const existingSlug = await Category.findOne({ slug: categoryData.slug, _id: { $ne: id } }).lean();
      if (existingSlug) {
        return handleResponse(res, 400, "The URL Slug already exists; please use a unique name");
      }
    }

    const updatedCategory = await Category.findByIdAndUpdate(
      id,
      { $set: categoryData },
      { new: true, runValidators: true },
    );

    if (!updatedCategory) return handleResponse(res, 404, "Category not found");

    let responsePayload = updatedCategory;
    if (updatedCategory.businessType === "laundry" || existing.businessType === "laundry") {
      const laundryDoc = await syncLaundryCategoryForCategory(
        updatedCategory,
        parseLaundryFields(req.body),
      );
      if (laundryDoc) {
        const plain = typeof updatedCategory.toObject === "function" ? updatedCategory.toObject() : { ...updatedCategory };
        plain.price = laundryDoc.price ?? 0;
        plain.pricingUnit = laundryDoc.pricingUnit || "per_piece";
        plain.turnaroundTime = laundryDoc.turnaroundTime || "";
        plain.laundryCategoryId = laundryDoc._id;
        responsePayload = plain;
      }
    }

    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });
    invalidateCategoryName(id).catch(err => {
      console.warn("[Category] Name cache invalidation failed:", err.message);
    });

    return handleResponse(res, 200, "Category updated successfully", responsePayload);
  } catch (error) {
    if (error.code === 11000) return handleResponse(res, 400, "Slug already exists");
    if (error?.name === "ValidationError" || error?.name === "CastError") return handleResponse(res, 400, error.message);
    return handleResponse(res, 500, `Category operation failed: ${error.message}`);
  }
};

/* ===============================
   DELETE CATEGORY
 ================================ */
export const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedIds = [];
    let hasLaundryCategory = false;

    const deleteWithChildren = async (parentId) => {
      const children = await Category.find({ parentId });
      for (const child of children) {
        if (child?.businessType === "laundry") hasLaundryCategory = true;
        await deleteWithChildren(child._id);
      }
      const deleted = await Category.findByIdAndDelete(parentId);
      if (deleted?.businessType === "laundry") hasLaundryCategory = true;
      deletedIds.push(parentId);
    };

    await deleteWithChildren(id);

    if (hasLaundryCategory && deletedIds.length > 0) {
      await deleteLaundryCategoriesByCategoryIds(deletedIds);
    }

    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });
    invalidateCategoryName(id).catch(err => {
      console.warn("[Category] Name cache invalidation failed:", err.message);
    });

    return handleResponse(res, 200, "Category and all descendants deleted");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
