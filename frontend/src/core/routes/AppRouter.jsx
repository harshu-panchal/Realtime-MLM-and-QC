import React, { lazy, useMemo, useEffect, Suspense } from 'react';
import { createBrowserRouter, RouterProvider, Outlet, Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from '../guards/ProtectedRoute';
import RoleGuard from '../guards/RoleGuard';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../constants/roles';
import RootErrorBoundary from '../../shared/components/RootErrorBoundary';
import { setActiveRole, ROLES } from '../auth/activeRoleStore';

// Providers for Customer Module
import { WishlistProvider } from '../../modules/customer/context/WishlistContext';
import { CartProvider } from '../../modules/customer/context/CartContext';
import { CartAnimationProvider } from '../../modules/customer/context/CartAnimationContext';
import { ProductDetailProvider } from '../../modules/customer/context/ProductDetailContext';
import { VariantSelectionProvider } from '../../modules/customer/context/VariantSelectionContext';
import { LocationProvider } from '../../modules/customer/context/LocationContext';
import { CommerceModeProvider } from '../../modules/customer/context/CommerceModeContext';
import { PageTransitionProvider } from '../../modules/customer/context/PageTransitionContext';
import ScrollToTop from '../../modules/customer/components/shared/ScrollToTop';

// Public Pages
// Seller / admin / delivery login pages load on demand so the customer app starts faster.
const Auth = lazy(() => import('../../modules/seller/pages/Auth'));
const ApplicationPending = lazy(() => import('../../modules/seller/pages/ApplicationPending'));
const AdminAuth = lazy(() => import('../../modules/admin/pages/AdminAuth'));
const DeliveryAuth = lazy(() => import('../../modules/delivery/pages/DeliveryAuth'));
const portalLoading = <div className="flex h-screen items-center justify-center font-outfit">Loading...</div>;
import CustomerAuth from '../../modules/customer/pages/CustomerAuth';
import { isAddMoneyPending } from '../../modules/customer/utils/signupAddMoney';
import LaundryRoute from '../../modules/laundry-app/LaundryRoute';

// Customer Pages (lazy-loaded)
const Home = lazy(() => import('../../modules/customer/pages/Home'));
const CategoriesPage = lazy(() => import('../../modules/customer/pages/CategoriesPage'));
const CategoryProductsPage = lazy(() => import('../../modules/customer/pages/CategoryProductsPage'));
const CategorySellersPage = lazy(() => import('../../modules/customer/pages/CategorySellersPage'));
const SellerStorefrontPage = lazy(() => import('../../modules/customer/pages/SellerStorefrontPage'));
const SellerCategoryProductsPage = lazy(() => import('../../modules/customer/pages/SellerCategoryProductsPage'));
const QuickCategoryBrowsePage = lazy(() => import('../../modules/customer/pages/QuickCategoryBrowsePage'));
const WishlistPage = lazy(() => import('../../modules/customer/pages/WishlistPage'));
const OffersPage = lazy(() => import('../../modules/customer/pages/OffersPage'));
const ShopByStorePage = lazy(() => import('../../modules/customer/pages/ShopByStorePage'));
const ProfilePage = lazy(() => import('../../modules/customer/pages/ProfilePage'));
const OrdersPage = lazy(() => import('../../modules/customer/pages/OrdersPage'));
const OrderTransactionsPage = lazy(() => import('../../modules/customer/pages/OrderTransactionsPage'));
const AddressesPage = lazy(() => import('../../modules/customer/pages/AddressesPage'));
const SettingsPage = lazy(() => import('../../modules/customer/pages/SettingsPage'));
const SupportPage = lazy(() => import('../../modules/customer/pages/SupportPage'));
const ChatPage = lazy(() => import('../../modules/customer/pages/ChatPage'));
const TermsPage = lazy(() => import('../../modules/customer/pages/TermsPage'));
const PrivacyPage = lazy(() => import('../../modules/customer/pages/PrivacyPage'));
const AboutPage = lazy(() => import('../../modules/customer/pages/AboutPage'));
const EditProfilePage = lazy(() => import('../../modules/customer/pages/EditProfilePage'));
const OrderDetailPage = lazy(() => import('../../modules/customer/pages/OrderDetailPage'));
const ProductDetailPage = lazy(() => import('../../modules/customer/pages/ProductDetailPage'));
const CheckoutPage = lazy(() => import('../../modules/customer/pages/CheckoutPage'));
const PaymentStatusPage = lazy(() => import('../../modules/customer/pages/PaymentStatusPage'));
const SearchPage = lazy(() => import('../../modules/customer/pages/SearchPage'));
const WalletPage = lazy(() => import('../../modules/customer/pages/WalletPage'));
const NotificationsPage = lazy(() => import('../../modules/customer/pages/NotificationsPage'));

// Lazy load heavy modules
const SellerModule = lazy(() => import('../../modules/seller/routes/index'));
const AdminModule = lazy(() => import('../../modules/admin/routes/index'));
const DeliveryModule = lazy(() => import('../../modules/delivery/routes/index'));
const DriverApp = lazy(() => import('../../modules/laundry-driver/DriverApp'));
const LaundrySellerApp = lazy(() => import('../../modules/laundry-seller/SellerApp'));
const PosApp = lazy(() => import('../../modules/pos/PosApp'));
const DynamicLegalPage = lazy(() => import('../../shared/components/DynamicLegalPage'));

const laundrySellerElement = (
    <Suspense fallback={<div className="flex h-screen items-center justify-center font-outfit">Loading...</div>}>
        <LaundrySellerApp />
    </Suspense>
);

import CustomerLayout from '../../modules/customer/components/layout/CustomerLayout';

const CustomerLayoutWrapper = () => {
    useEffect(() => {
        setActiveRole(ROLES.CUSTOMER);
    }, []);

    // Signup add-money step not finished: only the legal pages stay open.
    const { pathname } = useLocation();
    const { authData } = useAuth();
    if (authData?.customer && isAddMoneyPending() && !['/support', '/privacy'].includes(pathname)) {
        return <Navigate to="/login" replace />;
    }

    return (
        <CommerceModeProvider>
            <LocationProvider>
                <PageTransitionProvider>
                    <WishlistProvider>
                        <CartProvider>
                            <CartAnimationProvider>
                                <ProductDetailProvider>
                                    <VariantSelectionProvider>
                                        <ScrollToTop />
                                        <CustomerLayout>
                                            <Suspense fallback={<div className="flex h-screen items-center justify-center font-outfit">Loading...</div>}>
                                                <Outlet />
                                            </Suspense>
                                        </CustomerLayout>
                                    </VariantSelectionProvider>
                                </ProductDetailProvider>
                            </CartAnimationProvider>
                        </CartProvider>
                    </WishlistProvider>
                </PageTransitionProvider>
            </LocationProvider>
        </CommerceModeProvider>
    );
};

const AppRouter = () => {
    const router = useMemo(() => createBrowserRouter([
        {
            path: '/',
            element: <Outlet />,
            errorElement: <RootErrorBoundary />,
            children: [
                {
                    path: 'login',
                    element: <CustomerAuth />,
                },
                {
                    path: 'signup',
                    element: <CustomerAuth />,
                },
                {
                    path: 'seller/auth',
                    element: <Suspense fallback={portalLoading}><Auth /></Suspense>,
                },
                {
                    path: 'seller/pending-approval',
                    element: <Suspense fallback={portalLoading}><ApplicationPending /></Suspense>,
                },
                {
                    path: 'admin/auth',
                    element: <Suspense fallback={portalLoading}><AdminAuth /></Suspense>,
                },
                {
                    path: 'delivery/auth',
                    element: <Suspense fallback={portalLoading}><DeliveryAuth /></Suspense>,
                },
                // Public legal pages for each module
                {
                    path: 'seller/terms',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><DynamicLegalPage type="terms" audience="seller" /></Suspense>,
                },
                {
                    path: 'seller/privacy',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><DynamicLegalPage type="privacy" audience="seller" /></Suspense>,
                },
                {
                    path: 'delivery/support',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><DynamicLegalPage type="terms" audience="delivery" /></Suspense>,
                },
                {
                    path: 'delivery/privacy',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><DynamicLegalPage type="privacy" audience="delivery" /></Suspense>,
                },
                // POS billing panel for counter cashiers (own PIN login, separate session)
                {
                    path: 'pos',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><PosApp /></Suspense>,
                },
                // Laundry driver app (own OTP login, separate session)
                {
                    path: 'driver/*',
                    element: <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading...</div>}><DriverApp /></Suspense>,
                },
                // Laundry shop owner app (own OTP login, separate session — never routed to /seller/auth)
                {
                    path: 'laundaryseller/*',
                    element: laundrySellerElement,
                },
                {
                    path: 'laundryseller/*',
                    element: laundrySellerElement,
                },
                {
                    path: 'laundry-seller/*',
                    element: laundrySellerElement,
                },
                {
                    path: 'seller/laundry/*',
                    element: <Navigate to="/laundaryseller" replace />,
                },
                {
                    path: 'seller/laundary/*',
                    element: <Navigate to="/laundaryseller" replace />,
                },
                {
                    path: 'seller/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.SELLER]}>
                                <SellerModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'admin/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.ADMIN]}>
                                <AdminModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'delivery/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.DELIVERY]}>
                                <DeliveryModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'laundry/*',
                    element: <LaundryRoute />,
                },
                {
                    path: 'unauthorized',
                    element: <div className="flex h-screen items-center justify-center font-outfit">Unauthorized Access</div>,
                },
                {
                    element: <CustomerLayoutWrapper />,
                    children: [
                        { index: true, element: <Home /> },
                        { path: 'categories', element: <CategoriesPage /> },
                        { path: 'category/:categoryName', element: <CategoryProductsPage /> },
                        { path: 'category/:categoryId/sellers', element: <CategorySellersPage /> },
                        { path: 'quick/browse/:headerId', element: <QuickCategoryBrowsePage /> },
                        { path: 'quick/browse/:headerId/:categoryId', element: <QuickCategoryBrowsePage /> },
                        { path: 'quick/seller/:sellerId', element: <SellerStorefrontPage /> },
                        { path: 'quick/seller/:sellerId/category/:categoryId', element: <SellerCategoryProductsPage /> },
                        { path: 'product/:id', element: <ProductDetailPage /> },
                        { path: 'support', element: <TermsPage /> },
                        { path: 'privacy', element: <PrivacyPage /> },
                        { path: 'about', element: <AboutPage /> },
                        { path: 'offers', element: <OffersPage /> },
                        { path: 'shop-by-store', element: <ShopByStorePage /> },
                        { path: 'wishlist', element: <ProtectedRoute><WishlistPage /></ProtectedRoute> },
                        { path: 'orders', element: <ProtectedRoute><OrdersPage /></ProtectedRoute> },
                        { path: 'orders/:orderId', element: <ProtectedRoute><OrderDetailPage /></ProtectedRoute> },
                        { path: 'transactions', element: <ProtectedRoute><OrderTransactionsPage /></ProtectedRoute> },
                        { path: 'addresses', element: <ProtectedRoute><AddressesPage /></ProtectedRoute> },
                        { path: 'settings', element: <ProtectedRoute><SettingsPage /></ProtectedRoute> },
                        { path: 'help', element: <ProtectedRoute><SupportPage /></ProtectedRoute> },
                        { path: 'chat', element: <ProtectedRoute><ChatPage /></ProtectedRoute> },
                        { path: 'checkout', element: <ProtectedRoute><CheckoutPage /></ProtectedRoute> },
                        { path: 'payment-status', element: <PaymentStatusPage /> },
                        { path: 'profile', element: <ProtectedRoute><ProfilePage /></ProtectedRoute> },
                        { path: 'profile/edit', element: <ProtectedRoute><EditProfilePage /></ProtectedRoute> },
                        { path: 'wallet', element: <ProtectedRoute><WalletPage /></ProtectedRoute> },
                        { path: 'notifications', element: <ProtectedRoute><NotificationsPage /></ProtectedRoute> },
                        { path: 'search', element: <SearchPage /> },
                    ]
                },
                {
                    path: '*',
                    element: <Navigate to="/" replace />
                }
            ]
        }
    ]), []);

    return <RouterProvider router={router} />;
};

export default AppRouter;
