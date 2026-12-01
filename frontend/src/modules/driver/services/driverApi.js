import axiosInstance from "@core/api/axios";

export const driverApi = {
  sendSignupOtp: (formData) => axiosInstance.post("/driver/send-signup-otp", formData),
  sendLoginOtp: (data) => axiosInstance.post("/driver/send-login-otp", data),
  verifyOtp: (data) => axiosInstance.post("/driver/verify-otp", data),

  getProfile: () => axiosInstance.get("/driver/profile"),
  updateProfile: (data) => axiosInstance.put("/driver/profile", data),
  submitVerification: (formData) => axiosInstance.post("/driver/verification", formData),
  updateLocation: (data) => axiosInstance.post("/driver/location", data),
  deleteAccount: () => axiosInstance.delete("/driver/delete-account"),

  getJobs: () => axiosInstance.get("/driver/jobs"),
  acceptJob: (id) => axiosInstance.post(`/driver/jobs/${id}/accept`),
  declineJob: (id, data) => axiosInstance.post(`/driver/jobs/${id}/decline`, data),
  updateJobStatus: (id, data) => axiosInstance.patch(`/driver/jobs/${id}/status`, data),
  getHistory: () => axiosInstance.get("/driver/history"),
};

export default driverApi;
