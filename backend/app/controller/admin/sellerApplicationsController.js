import handleResponse from "../../utils/helper.js";
import getPagination from "../../utils/pagination.js";
import {
  approveSellerApplicationById,
  getPendingSellerApplications,
  rejectSellerApplicationById,
  setSellerCommission,
  suspendSellerById,
  revokeSellerSuspensionById,
  deleteSellerById,
} from "../../services/admin/sellerApplicationService.js";
import { getAdminSellerCommissionReport } from "../../services/sellerCommissionService.js";

export const getPendingSellers = async (req, res) => {
  try {
    const { q = "", status = "pending" } = req.query;
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 100,
    });

    const data = await getPendingSellerApplications({
      q,
      status,
      page,
      limit,
      skip,
    });

    return handleResponse(res, 200, "Pending seller applications fetched", data);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const approveSellerApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const { commissionValue, dailySubscriptionFee } = req.body || {};
    const seller = await approveSellerApplicationById({
      sellerId: id,
      reviewedBy: req.user.id,
      commissionValue,
      dailySubscriptionFee,
    });

    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    return handleResponse(res, 200, "Seller approved successfully", seller);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const updateSellerCommission = async (req, res) => {
  try {
    const { id } = req.params;
    const { commissionValue } = req.body || {};
    const seller = await setSellerCommission({
      sellerId: id,
      commissionValue,
      adminId: req.user.id,
    });

    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    return handleResponse(res, 200, "Seller commission updated successfully", seller);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const rejectSellerApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const seller = await rejectSellerApplicationById({
      sellerId: id,
      reviewedBy: req.user.id,
      reason,
    });

    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    return handleResponse(res, 200, "Seller application rejected", seller);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const suspendSeller = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const seller = await suspendSellerById({
      sellerId: id,
      reviewedBy: req.user.id,
      reason,
    });

    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    return handleResponse(res, 200, "Seller suspended successfully", seller);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const deleteSeller = async (req, res) => {
  try {
    const { id } = req.params;
    const seller = await deleteSellerById({ sellerId: id });

    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    return handleResponse(res, 200, "Seller deleted successfully from database", { id });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};


/* Revoke a seller suspension → restores the status they had before (approved / pending). */
export const revokeSellerSuspension = async (req, res) => {
  try {
    const seller = await revokeSellerSuspensionById({ sellerId: req.params.id, reviewedBy: req.user.id });
    if (!seller) return handleResponse(res, 404, "Seller not found");
    return handleResponse(res, 200, "Seller suspension revoked successfully", seller);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* Seller → admin commission report (per seller + per order). Read-only. */
export const getSellerCommissionReport = async (req, res) => {
  try {
    const { sellerId, from, to, page, limit } = req.query;
    const data = await getAdminSellerCommissionReport({ sellerId, from, to, page, limit });
    return handleResponse(res, 200, "Seller commission report fetched", data);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
