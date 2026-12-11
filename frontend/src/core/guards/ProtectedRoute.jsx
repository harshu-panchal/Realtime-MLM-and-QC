import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@core/context/AuthContext';

const ProtectedRoute = ({ children }) => {
    const { isAuthenticated, isLoading, user } = useAuth();
    const location = useLocation();

    if (isLoading) {
        return (
            <div className="flex h-screen w-full items-center justify-center">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    if (!isAuthenticated) {
        if (location.pathname.startsWith('/admin')) {
            return <Navigate to="/admin/auth" state={{ from: location }} replace />;
        }
        if (location.pathname.startsWith('/seller')) {
            return <Navigate to="/seller/auth" state={{ from: location }} replace />;
        }
        if (location.pathname.startsWith('/delivery')) {
            return <Navigate to="/delivery/auth" state={{ from: location }} replace />;
        }
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    if (location.pathname.startsWith('/seller')) {
        const applicationStatus =
            user?.applicationStatus || (user?.isVerified ? 'approved' : 'pending');
        const isApprovedSeller =
            Boolean(user) &&
            user.isVerified === true &&
            user.isActive === true &&
            applicationStatus === 'approved';

        // Wallet-suspended seller (balance / subscription): allow only the Money Request page to recharge.
        const isWalletSuspended = applicationStatus === 'suspended' && user?.walletSuspended === true;
        if (!isApprovedSeller && isWalletSuspended && location.pathname.startsWith('/seller/withdrawals')) {
            return <>{children}</>;
        }
        // New shop with the onboarding fee due (paid from the wallet): allow only the Money Request page.
        const isOnboardingFeeDue = applicationStatus === 'pending' && user?.onboardingPayment?.status === 'due';
        if (!isApprovedSeller && isOnboardingFeeDue && location.pathname.startsWith('/seller/withdrawals')) {
            return <>{children}</>;
        }

        if (!isApprovedSeller) {
            return (
                <Navigate
                    to="/seller/pending-approval"
                    state={{
                        approvalRequired: true,
                        applicationStatus,
                        rejectionReason: user?.rejectionReason || '',
                        walletSuspended: isWalletSuspended,
                    }}
                    replace
                />
            );
        }
    }

    return <>{children}</>;
};

export default ProtectedRoute;
