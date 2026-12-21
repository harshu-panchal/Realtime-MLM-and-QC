import mongoose from "mongoose";
import User from "../../models/customer.js";
import Order from "../../models/order.js";
import Wallet from "../../models/wallet.js";
import MlmTree from "../../models/mlmTree.js";
import { getCustomerBalance } from "../finance/walletService.js";

export async function getUsersData({ page, limit, skip }) {
  const pipeline = [
    { $match: { role: "user" } },
    {
      $lookup: {
        from: "orders",
        localField: "_id",
        foreignField: "customer",
        as: "userOrders",
      },
    },
    {
      $project: {
        id: { $toString: "$_id" },
        name: { $ifNull: ["$name", "Unnamed Customer"] },
        email: 1,
        phone: 1,
        joinedDate: "$createdAt",
        status: {
          $cond: [
            { $eq: ["$isSuspended", true] },
            "suspended",
            { $cond: [{ $eq: ["$isActive", false] }, "inactive", "active"] },
          ],
        },
        suspensionReason: 1,
        suspendedAt: 1,
        totalOrders: { $size: "$userOrders" },
        totalSpent: { $sum: "$userOrders.pricing.total" },
        lastOrderDate: { $max: "$userOrders.createdAt" },
        avatar: {
          $concat: [
            "https://api.dicebear.com/7.x/avataaars/svg?seed=",
            { $ifNull: ["$name", "Customer"] },
          ],
        },
        walletBalance: { $ifNull: ["$walletBalance", 0] },
        weeklySubscription: 1,
      },
    },
    { $sort: { totalOrders: -1 } },
  ];

  const [result] = await User.aggregate([
    ...pipeline,
    {
      $facet: {
        totalCount: [{ $count: "count" }],
        items: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ]);

  const total = result?.totalCount?.[0]?.count ?? 0;
  const items = (result?.items ?? []).map((u) => {
    let bal = Number(u.walletBalance || 0);
    if (bal < 0.01) bal = 0;
    return {
      ...u,
      walletBalance: bal,
    };
  });

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/** Suspend a customer (same as sellers): they cannot log in or use the app until revoked. */
export async function suspendUserById({ userId, reason = "" }) {
  const user = await User.findById(userId).select("isSuspended").lean();
  if (!user) return null;
  if (user.isSuspended) {
    const err = new Error("Customer is already suspended");
    err.statusCode = 409;
    throw err;
  }
  return User.findByIdAndUpdate(
    userId,
    { $set: { isSuspended: true, suspensionReason: reason || "Suspended by Admin", suspendedAt: new Date() } },
    { new: true },
  ).select("name phone isSuspended suspensionReason suspendedAt").lean();
}

/** Revoke a suspension: the customer can use the app again. */
export async function revokeUserSuspensionById({ userId }) {
  const user = await User.findById(userId).select("isSuspended").lean();
  if (!user) return null;
  if (!user.isSuspended) {
    const err = new Error("Customer is not suspended");
    err.statusCode = 409;
    throw err;
  }
  return User.findByIdAndUpdate(
    userId,
    { $set: { isSuspended: false }, $unset: { suspensionReason: 1, suspendedAt: 1 } },
    { new: true },
  ).select("name phone isSuspended").lean();
}

export async function getUserByIdData(id) {
  const user = await User.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(id),
        role: "user",
      },
    },
    {
      $lookup: {
        from: "orders",
        localField: "_id",
        foreignField: "customer",
        as: "userOrders",
      },
    },
    {
      $project: {
        id: { $toString: "$_id" },
        name: { $ifNull: ["$name", "Unnamed Customer"] },
        email: 1,
        phone: 1,
        joinedDate: "$createdAt",
        status: {
          $cond: [
            { $eq: ["$isSuspended", true] },
            "suspended",
            { $cond: [{ $eq: ["$isActive", false] }, "inactive", "active"] },
          ],
        },
        suspensionReason: 1,
        suspendedAt: 1,
        totalOrders: { $size: "$userOrders" },
        totalSpent: { $sum: "$userOrders.pricing.total" },
        lastOrderDate: { $max: "$userOrders.createdAt" },
        avatar: {
          $concat: [
            "https://api.dicebear.com/7.x/avataaars/svg?seed=",
            { $ifNull: ["$name", "Customer"] },
          ],
        },
        addresses: { $ifNull: ["$addresses", []] },
        walletBalance: { $ifNull: ["$walletBalance", 0] },
        weeklySubscription: 1,
      },
    },
  ]);

  if (!user || user.length === 0) {
    return null;
  }

  const [recentOrders, authoritativeBalance, mlmNode] = await Promise.all([
    Order.find({ customer: id })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate("items.product", "name mainImage"),
    getCustomerBalance(id),
    MlmTree.findOne({ entityId: id }).lean()
  ]);

  const selectedUser = user[0];
  const addresses = Array.isArray(selectedUser.addresses)
    ? selectedUser.addresses
    : [];

  const finalWalletBalance = authoritativeBalance > 0
    ? authoritativeBalance
    : (Number(selectedUser.walletBalance) || (Number(mlmNode?.weeklyAccumulatedIncome) || 0));

  // If balance is tiny fraction (< 1 paisa like 0.001), treat as 0 until real pair matches
  const displayWalletBalance = finalWalletBalance < 0.01 ? 0 : Number(finalWalletBalance.toFixed(2));

  return {
    ...selectedUser,
    walletBalance: displayWalletBalance,
    mlmTree: mlmNode ? {
      leftBalance: Number(mlmNode.leftBalance) > 100 ? 0 : (Number(mlmNode.leftBalance) || 0),
      rightBalance: Number(mlmNode.rightBalance) > 100 ? 0 : (Number(mlmNode.rightBalance) || 0),
      weeklyAccumulatedIncome: mlmNode.weeklyAccumulatedIncome || 0,
      totalEarning: mlmNode.totalEarning || 0
    } : null,
    addresses,
    recentOrders: recentOrders.map((order) => ({
      id: order.orderId,
      _id: order._id,
      itemsCount: order.items.length,
      amount: order.pricing.total,
      date: order.createdAt,
      status: order.status,
    })),
  };
}
