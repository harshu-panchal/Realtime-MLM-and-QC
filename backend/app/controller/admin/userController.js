import handleResponse from "../../utils/helper.js";
import getPagination from "../../utils/pagination.js";
import {
  getUserByIdData,
  getUsersData,
  suspendUserById,
  revokeUserSuspensionById,
} from "../../services/admin/userAdminService.js";

export const suspendUser = async (req, res) => {
  try {
    const user = await suspendUserById({ userId: req.params.id, reason: String(req.body?.reason || "").trim() });
    if (!user) return handleResponse(res, 404, "Customer not found");
    return handleResponse(res, 200, "Customer suspended successfully", user);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const revokeUserSuspension = async (req, res) => {
  try {
    const user = await revokeUserSuspensionById({ userId: req.params.id });
    if (!user) return handleResponse(res, 404, "Customer not found");
    return handleResponse(res, 200, "Customer suspension revoked successfully", user);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const getUsers = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 200,
    });

    const data = await getUsersData({ page, limit, skip });
    return handleResponse(res, 200, "Users fetched successfully", data);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await getUserByIdData(id);

    if (!user) {
      return handleResponse(res, 404, "Customer not found");
    }

    return handleResponse(
      res,
      200,
      "Customer details fetched successfully",
      user,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
