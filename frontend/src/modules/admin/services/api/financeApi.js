import axiosInstance from '@core/api/axios';

/**
 * Admin finance, wallet, payouts, and cash-collection endpoints.
 * Per-domain split (P4.5).
 */
export const adminFinanceApi = {
    getAdminWalletData: (params) =>
        axiosInstance.get('/admin/wallet-data', { params }),

    getFinanceSummary: () => axiosInstance.get('/admin/finance/summary'),
    getFinanceLedger: (params) =>
        axiosInstance.get('/admin/finance/ledger', { params }),
    getFinancePayouts: (params) =>
        axiosInstance.get('/admin/finance/payouts', { params }),
    processFinancePayouts: (data) =>
        axiosInstance.post('/admin/finance/payouts/process', data),
    exportFinanceStatement: (params) =>
        axiosInstance.get('/admin/finance/export-statement', {
            params,
            responseType: 'blob',
        }),

    // Delivery payouts / funds
    getDeliveryTransactions: (params) =>
        axiosInstance.get('/admin/delivery-transactions', { params }),
    settleTransaction: (id) =>
        axiosInstance.put(`/admin/transactions/${id}/settle`),
    bulkSettleDelivery: () =>
        axiosInstance.put('/admin/transactions/bulk-settle-delivery'),

    // Seller / Delivery withdrawals
    getSellerWithdrawals: (params) =>
        axiosInstance.get('/admin/seller-withdrawals', { params }),
    getDeliveryWithdrawals: (params) =>
        axiosInstance.get('/admin/delivery-withdrawals', { params }),
    getCustomerWithdrawals: (params) =>
        axiosInstance.get('/admin/customer-withdrawals', { params }),
    getSellerTransactions: (params) =>
        axiosInstance.get('/admin/seller-transactions', { params }),
    updateWithdrawalStatus: (id, data) =>
        axiosInstance.put(`/admin/withdrawals/${id}`, data),

    // Cash Collection Hub
    getDeliveryCashBalances: (params) =>
        axiosInstance.get('/admin/delivery-cash', { params }),
    getRiderCashDetails: (id) =>
        axiosInstance.get(`/admin/rider-cash-details/${id}`),
    settleRiderCash: (data) => axiosInstance.post('/admin/settle-cash', data),
    getCashSettlementHistory: (params) =>
        axiosInstance.get('/admin/cash-history', { params }),

    // Wallet deposits (bank transfer + receipt + UTR)
    getWalletDeposits: (params) => axiosInstance.get('/admin/wallet-deposits', { params }),
    getWalletDepositReceipt: (id) => axiosInstance.get(`/admin/wallet-deposits/${id}/receipt`, { responseType: 'blob' }),
    approveWalletDeposit: (id, data) => axiosInstance.put(`/admin/wallet-deposits/${id}/approve`, data),
    rejectWalletDeposit: (id, data) => axiosInstance.put(`/admin/wallet-deposits/${id}/reject`, data),

    // Automatic seller settlement
    getSettlements: (params) => axiosInstance.get('/admin/settlements', { params }),
    runSettlementsNow: () => axiosInstance.post('/admin/settlements/run'),
    completeSettlement: (id, data) => axiosInstance.put(`/admin/settlements/${id}/complete`, data),
    failSettlement: (id, data) => axiosInstance.put(`/admin/settlements/${id}/fail`, data),
    retrySettlement: (id) => axiosInstance.put(`/admin/settlements/${id}/retry`),
    getSellerWallets: (params) => axiosInstance.get('/admin/seller-wallets', { params }),
    setSellerBankVerified: (sellerId, data) => axiosInstance.put(`/admin/sellers/${sellerId}/bank-verification`, data),
};

export default adminFinanceApi;
