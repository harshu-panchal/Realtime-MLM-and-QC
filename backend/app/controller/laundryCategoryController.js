import mongoose from "mongoose";
import LaundryCategory from "../models/laundryCategory.js";
import handleResponse from "../utils/helper.js";
import { buildKey, getOrSet, getTTL } from "../services/cacheService.js";
import { buildSearchRegex } from "../utils/regex.js";
import {
  createCategory,
  updateCategory,
  deleteCategory,
} from "./categoryController.js";

function sortNodes(nodes) {
  nodes.sort((a, b) => {
    const orderDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  nodes.forEach((node) => {
    if (Array.isArray(node.children) && node.children.length > 0) {
      sortNodes(node.children);
    }
  });
  return nodes;
}

export function buildLaundryTree(docs = []) {
  const nodeMap = new Map();
  const normalized = docs.map((doc) => {
    const canonicalId = doc.categoryId || doc._id;
    const node = {
      ...doc,
      _id: canonicalId,
      id: String(canonicalId),
      laundryCategoryId: doc._id,
      businessType: "laundry",
      children: [],
    };
    nodeMap.set(String(canonicalId), node);
    return node;
  });

  const roots = [];
  for (const node of normalized) {
    const parentKey = node.parentId ? String(node.parentId) : null;
    if (parentKey && nodeMap.has(parentKey)) {
      nodeMap.get(parentKey).children.push(node);
    } else if (node.type === "header" || !parentKey) {
      roots.push(node);
    }
  }

  return sortNodes(roots);
}

/**
 * GET /api/laundry-categories (public, active-only)
 * GET /api/admin/laundry-categories (admin, all statuses by default)
 */
export const getLaundryCategories = async (req, res) => {
  try {
    const isAdminRoute = String(req.baseUrl || "").includes("/admin");
    const { tree, type, parentId, search, status } = req.query;

    const query = {};
    if (!isAdminRoute) {
      query.status = "active";
    } else if (status === "active" || status === "inactive") {
      query.status = status;
    }

    if (tree !== "true" && (type === "header" || type === "category" || type === "subcategory")) {
      query.type = type;
    }

    if (tree !== "true" && parentId && parentId !== "all" && mongoose.Types.ObjectId.isValid(String(parentId))) {
      query.parentId = parentId;
    }

    const trimmedSearch = String(search || "").trim();
    if (trimmedSearch) {
      const safeRegex = buildSearchRegex(trimmedSearch, { anchored: false });
      query.$or = [{ name: safeRegex }, { slug: safeRegex }, { description: safeRegex }];
    }

    const canUseCache = !trimmedSearch && (!parentId || parentId === "all");
    const fetchData = async () => {
      const docs = await LaundryCategory.find(query)
        .sort({ sortOrder: 1, name: 1, _id: 1 })
        .lean();

      if (tree === "true") {
        return buildLaundryTree(docs);
      }

      return docs.map((doc) => {
        const canonicalId = doc.categoryId || doc._id;
        return {
          ...doc,
          _id: canonicalId,
          id: String(canonicalId),
          laundryCategoryId: doc._id,
          businessType: "laundry",
        };
      });
    };

    const result = canUseCache
      ? await getOrSet(
          buildKey(
            "catalog",
            "categories",
            `laundry:${isAdminRoute ? "admin" : "public"}:${tree === "true" ? "tree" : "flat"}:${query.type || "all"}:${query.status || "all"}`,
          ),
          fetchData,
          getTTL("categories"),
        )
      : await fetchData();

    return handleResponse(res, 200, "Laundry categories fetched successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const createLaundryCategory = async (req, res) => {
  req.body = { ...(req.body || {}), businessType: "laundry" };
  return createCategory(req, res);
};

async function resolveLinkedCategoryId(id) {
  if (!mongoose.Types.ObjectId.isValid(String(id || ""))) return id;
  const laundryDoc = await LaundryCategory.findOne({
    $or: [{ _id: id }, { categoryId: id }],
  })
    .select("categoryId")
    .lean();
  return laundryDoc?.categoryId ? String(laundryDoc.categoryId) : id;
}

export const updateLaundryCategory = async (req, res) => {
  req.params.id = await resolveLinkedCategoryId(req.params.id);
  req.body = { ...(req.body || {}), businessType: "laundry" };
  return updateCategory(req, res);
};

export const deleteLaundryCategory = async (req, res) => {
  req.params.id = await resolveLinkedCategoryId(req.params.id);
  return deleteCategory(req, res);
};
