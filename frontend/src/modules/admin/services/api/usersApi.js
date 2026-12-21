import axiosInstance from '@core/api/axios';

/**
 * Admin user, seller, and reports endpoints.
 * Per-domain split (P4.5).
 */
export const adminUsersApi = {
    getStats: () => axiosInstance.get('/admin/stats'),
    getReports: () => axiosInstance.get('/admin/reports'),

    getUsers: (params) => axiosInstance.get('/admin/users', { params }),
    getUserById: (id) => axiosInstance.get(`/admin/users/${id}`),
    suspendUser: (id, data) => axiosInstance.patch(`/admin/users/${id}/suspend`, data),
    revokeUserSuspension: (id) => axiosInstance.patch(`/admin/users/${id}/revoke-suspension`),

    getSellers: (params) => axiosInstance.get('/admin/sellers', { params }),
    getActiveSellers: (params) =>
        axiosInstance.get('/admin/sellers/active', { params }),
    getSellerLocations: (params) =>
        axiosInstance.get('/admin/sellers/locations', { params }),
    getPendingSellers: (params) =>
        axiosInstance.get('/admin/sellers/pending', { params }),
    approveSeller: (id, data) => axiosInstance.patch(`/admin/sellers/approve/${id}`, data),
    rejectSeller: (id, data) =>
        axiosInstance.delete(`/admin/sellers/reject/${id}`, { data }),
    suspendSeller: (id, data) =>
        axiosInstance.patch(`/admin/sellers/${id}/suspend`, data),
    deleteSeller: (id) =>
        axiosInstance.delete(`/admin/sellers/${id}`),
    revokeSellerSuspension: (id) =>
        axiosInstance.patch(`/admin/sellers/${id}/revoke-suspension`),
    updateSellerCommission: (id, data) =>
        axiosInstance.patch(`/admin/sellers/${id}/commission`, data),

    getBusinessTypeChangeRequests: (params) =>
        axiosInstance.get('/admin/sellers/business-type-requests', { params }),
    approveBusinessTypeChangeRequest: (sellerId, data) =>
        axiosInstance.post(`/admin/sellers/${sellerId}/business-type-request/approve`, data),
    rejectBusinessTypeChangeRequest: (sellerId, data) =>
        axiosInstance.post(`/admin/sellers/${sellerId}/business-type-request/reject`, data),
};

export default adminUsersApi;

