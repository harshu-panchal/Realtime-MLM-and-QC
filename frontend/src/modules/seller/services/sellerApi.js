import axiosInstance from '@core/api/axios';

export const sellerApi = {
    login: (data) => axiosInstance.post('/seller/login', data),
    signup: (data) => axiosInstance.post('/seller/signup', data),
    checkExists: (data) => axiosInstance.post('/seller/check-exists', data),
    sendVerificationOtp: (data) => axiosInstance.post('/seller/verification/send-otp', data),
    verifyVerificationOtp: (data) => axiosInstance.post('/seller/verification/verify-otp', data),
    sendResetOtp: (data) => axiosInstance.post('/seller/forgot-password/send-otp', data),
    verifyResetOtp: (data) => axiosInstance.post('/seller/forgot-password/verify-otp', data),
    resetPassword: (data) => axiosInstance.post('/seller/reset-password', data),
    createOnboardingOrder: (data) => axiosInstance.post('/seller/onboarding/create-order', data),
    verifyOnboardingPayment: (data) => axiosInstance.post('/seller/onboarding/verify-payment', data),
    // Products
    getProducts: (params) => axiosInstance.get('/products/seller/me', { params }),
    getProductById: (id) => axiosInstance.get(`/products/${id}`),
    createProduct: (data) => axiosInstance.post('/products', data),
    updateProduct: (id, data) => axiosInstance.put(`/products/${id}`, data),
    deleteProduct: (id) => axiosInstance.delete(`/products/${id}`),

    // Categories (Public)
    getCategories: () => axiosInstance.get('/admin/categories'),
    getCategoryTree: () => axiosInstance.get('/admin/categories?tree=true'),
    // Header categories (from DB) for the seller's business type, used at registration
    getHeaderCategories: (businessType) => axiosInstance.get('/categories', { params: { tree: true, businessType } }),

    // Others
    getStats: (range) => axiosInstance.get('/seller/stats', { params: { range } }),
    getOrders: (params) => axiosInstance.get('/orders/seller-orders', { params }),
    updateOrderStatus: (orderId, data) => axiosInstance.put(`/orders/status/${orderId}`, data),
    // 'Pay to Seller' orders: Payment Completed / Payment Incomplete
    updateDirectPayment: (orderId, status) => axiosInstance.patch(`/orders/${orderId}/direct-payment`, { status }),
    getEarnings: () => axiosInstance.get('/seller/earnings'),
    getWalletSummary: () => axiosInstance.get('/seller/wallet/summary'),
    getProfile: () => axiosInstance.get('/seller/profile'),
    updateProfile: (data) => axiosInstance.put('/seller/profile', data),
    getSubscriptionStatus: () => axiosInstance.get('/seller/subscription/status'),
    createSubscriptionOrder: () => axiosInstance.post('/seller/subscription/create-order'),
    verifySubscriptionPayment: (data) => axiosInstance.post('/seller/subscription/verify-payment', data),
    paySubscriptionFromWallet: () => axiosInstance.post('/seller/subscription/pay-from-wallet'),
    getDeliveryBoys: () => axiosInstance.get('/seller/delivery-boys'),
    // Payment details customers use to pay this shop directly (QR / UPI / bank)
    getPaymentDetails: () => axiosInstance.get('/seller/payment-details'),
    updatePaymentDetails: (formData) => axiosInstance.put('/seller/payment-details', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    addDeliveryBoy: (data) => axiosInstance.post('/seller/delivery-boys', data),
    removeDeliveryBoy: (id) => axiosInstance.delete(`/seller/delivery-boys/${id}`),
    uploadMedia: (formData) => axiosInstance.post('/media/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
    }),
    requestBusinessTypeChange: (data) => axiosInstance.post('/seller/business-type-request', data),

    // Stock
    adjustStock: (data) => axiosInstance.post('/products/adjust-stock', data),
    getStockHistory: () => axiosInstance.get('/products/stock-history'),

    // Notifications
    getNotifications: () => axiosInstance.get('/notifications'),
    markNotificationRead: (id) => axiosInstance.put(`/notifications/${id}/read`),
    markAllNotificationsRead: () => axiosInstance.put('/notifications/mark-all-read'),

    // Money Requests
    requestWithdrawal: (data) => axiosInstance.post('/seller/request-withdrawal', data),

    // Commission wallet
    getCommissionSummary: (params) => axiosInstance.get('/seller/commission/summary', { params }),
    createWalletRechargeOrder: (data) => axiosInstance.post('/seller/wallet/recharge/create-order', data),
    verifyWalletRecharge: (data) => axiosInstance.post('/seller/wallet/recharge/verify', data),
    // Add money by bank transfer (receipt + UTR, credited after admin verification)
    getWalletDeposits: (params) => axiosInstance.get('/seller/wallet/deposits', { params }),
    submitWalletDeposit: (formData) => axiosInstance.post('/seller/wallet/deposits', formData),
    getWalletDepositReceipt: (id) => axiosInstance.get(`/seller/wallet/deposits/${id}/receipt`, { responseType: 'blob' }),

    // Returns
    getReturns: (params) => axiosInstance.get('/orders/seller-returns', { params }),
    getReturnDetails: (orderId) => axiosInstance.get(`/orders/${orderId}/returns`),
    approveReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/approve`, data),
    rejectReturn: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/reject`, data),
    assignReturnDelivery: (orderId, data) => axiosInstance.put(`/orders/returns/${orderId}/assign-delivery`, data),
};
