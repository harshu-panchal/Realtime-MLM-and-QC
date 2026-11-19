import mongoose from "mongoose";
import Delivery from "../../models/delivery.js";
import Order from "../../models/order.js";
import handleResponse from "../../utils/helper.js";
import getPagination from "../../utils/pagination.js";

export const getDeliveryPartners = async (req, res) => {
  try {
    const { status, verified } = req.query;
    const query = {};

    if (status === "online") {
      query.isOnline = true;
    } else if (status === "offline") {
      query.isOnline = false;
    }

    if (verified === "true") {
      query.isVerified = true;
    } else if (verified === "false") {
      query.isVerified = false;
    }

    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 200,
    });

    const [deliveryPartners, total] = await Promise.all([
      Delivery.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Delivery.countDocuments(query),
    ]);

    return handleResponse(res, 200, "Delivery partners fetched successfully", {
      items: deliveryPartners,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const approveDeliveryPartner = async (req, res) => {
  try {
    const { id } = req.params;
    const rider = await Delivery.findByIdAndUpdate(
      id,
      { isVerified: true },
      { new: true },
    );

    if (!rider) {
      return handleResponse(res, 404, "Rider not found");
    }

    return handleResponse(res, 200, "Rider approved successfully", rider);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const rejectDeliveryPartner = async (req, res) => {
  try {
    const { id } = req.params;
    const rider = await Delivery.findByIdAndDelete(id);

    if (!rider) {
      return handleResponse(res, 404, "Rider not found");
    }

    return handleResponse(
      res,
      200,
      "Rider application rejected and removed",
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getActiveFleet = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 200,
    });

    const query = {
      deliveryBoy: { $ne: null },
      status: {
        $in: ["confirmed", "packed", "shipped", "out_for_delivery"],
      },
    };

    const [activeOrders, total] = await Promise.all([
      Order.find(query)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("deliveryBoy", "name phone documents vehicleType")
        .populate("seller", "shopName address name")
        .populate("customer", "name phone")
        .lean(),
      Order.countDocuments(query),
    ]);

    const fleetData = activeOrders.map((order) => ({
      id: order.orderId,
      status:
        order.status === "out_for_delivery"
          ? "On the Way"
          : order.status === "packed"
            ? "At Pickup"
            : order.status === "shipped"
              ? "In Transit"
              : "Assigned",
      deliveryBoy: {
        name: order.deliveryBoy?.name || "Unknown",
        phone: order.deliveryBoy?.phone || "N/A",
        id: order.deliveryBoy?._id || "N/A",
        vehicle: order.deliveryBoy?.vehicleType || "N/A",
        image:
          order.deliveryBoy?.documents?.profileImage ||
          "https://via.placeholder.com/200",
      },
      seller: {
        name: order.seller?.shopName || order.seller?.name || "Unknown",
      },
      customer: {
        name: order.customer?.name || "Guest",
        phone: order.customer?.phone || "N/A",
      },
      lastUpdate: order.updatedAt,
    }));

    return handleResponse(res, 200, "Active fleet fetched successfully", {
      items: fleetData,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* Delivery boys added by sellers (Free Delivery) with their seller details. Read-only. */
export const getSellerDeliveryBoysAdmin = async (req, res) => {
  try {
    const { sellerId, q, status } = req.query;
    const { page, limit, skip } = getPagination(req, { defaultLimit: 25, maxLimit: 100 });

    const query = { sellerId: { $ne: null } };
    if (sellerId && mongoose.Types.ObjectId.isValid(String(sellerId))) query.sellerId = sellerId;
    if (status === "active") query.isActive = { $ne: false };
    if (status === "removed") query.isActive = false;
    const term = String(q || "").trim();
    if (term) {
      const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [{ name: rx }, { phone: rx }, { vehicleNumber: rx }];
    }

    const [items, total, perSeller] = await Promise.all([
      Delivery.find(query)
        .select("name phone vehicleType vehicleNumber isOnline isActive createdAt sellerId")
        .populate("sellerId", "shopName name phone freeDelivery")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Delivery.countDocuments(query),
      Delivery.aggregate([
        { $match: { sellerId: { $ne: null } } },
        {
          $group: {
            _id: "$sellerId",
            total: { $sum: 1 },
            active: { $sum: { $cond: [{ $ne: ["$isActive", false] }, 1, 0] } },
            online: { $sum: { $cond: [{ $and: [{ $eq: ["$isOnline", true] }, { $ne: ["$isActive", false] }] }, 1, 0] } },
          },
        },
        { $lookup: { from: "sellers", localField: "_id", foreignField: "_id", as: "seller" } },
        { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
        { $project: { total: 1, active: 1, online: 1, shopName: "$seller.shopName", ownerName: "$seller.name", freeDelivery: "$seller.freeDelivery" } },
        { $sort: { total: -1 } },
      ]),
    ]);

    // Delivered orders per rider (from DB).
    const riderIds = items.map((r) => r._id);
    const deliveredAgg = riderIds.length
      ? await Order.aggregate([
          { $match: { deliveryBoy: { $in: riderIds }, status: "delivered" } },
          { $group: { _id: "$deliveryBoy", count: { $sum: 1 } } },
        ])
      : [];
    const deliveredMap = new Map(deliveredAgg.map((d) => [String(d._id), d.count]));

    return handleResponse(res, 200, "Seller delivery boys fetched", {
      items: items.map((r) => ({
        id: String(r._id),
        name: r.name,
        phone: r.phone,
        vehicleType: r.vehicleType,
        vehicleNumber: r.vehicleNumber || "",
        isOnline: !!r.isOnline,
        isActive: r.isActive !== false,
        addedAt: r.createdAt,
        deliveredOrders: deliveredMap.get(String(r._id)) || 0,
        seller: r.sellerId
          ? {
              id: String(r.sellerId._id),
              shopName: r.sellerId.shopName,
              ownerName: r.sellerId.name,
              phone: r.sellerId.phone,
              freeDelivery: !!r.sellerId.freeDelivery,
            }
          : null,
      })),
      sellers: perSeller.map((s) => ({
        sellerId: String(s._id),
        shopName: s.shopName || "-",
        ownerName: s.ownerName || "-",
        freeDelivery: !!s.freeDelivery,
        total: s.total,
        active: s.active,
        online: s.online,
      })),
      page,
      limit,
      total,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
