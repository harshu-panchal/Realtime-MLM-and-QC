import axiosInstance from "@core/api/axios";

/**
 * Admin Laundry Driver verification & laundry pickup/drop dispatch APIs.
 */
export const adminDriverApi = {
  // Driver Verification & Fleet Directory
  getDrivers: (params) => axiosInstance.get("/admin/drivers", { params }),
  getDriverDetail: (id) => axiosInstance.get(`/admin/drivers/${id}`),
  approveDriver: (id, data = {}) => axiosInstance.patch(`/admin/drivers/${id}/approve`, data),
  rejectDriver: (id, data) => axiosInstance.patch(`/admin/drivers/${id}/reject`, data),
  suspendDriver: (id, data = {}) => axiosInstance.patch(`/admin/drivers/${id}/suspend`, data),
  reactivateDriver: (id) => axiosInstance.patch(`/admin/drivers/${id}/reactivate`),
  deleteDriver: (id) => axiosInstance.delete(`/admin/drivers/${id}`),

  // Laundry Pickup & Drop Bookings
  getLaundryBookings: (params) => axiosInstance.get("/admin/laundry-bookings", { params }),
  createLaundryBooking: (data) => axiosInstance.post("/admin/laundry-bookings", data),
  assignLaundryBooking: (id, data) =>
    axiosInstance.patch(`/admin/laundry-bookings/${id}/assign`, data),
  updateLaundryBookingStatus: (id, data) =>
    axiosInstance.patch(`/admin/laundry-bookings/${id}/status`, data),
  settleLaundryBooking: (id, data) =>
    axiosInstance.patch(`/admin/laundry-bookings/${id}/settle`, data),
};

export default adminDriverApi;
