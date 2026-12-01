import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, LayoutGrid, CalendarCheck, Wallet, User, ShoppingCart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCart } from '../../context/CartContext';
import { useCommerceMode } from '../../context/CommerceModeContext';
import { motion } from 'framer-motion';

// Class names are written out in full so Tailwind can detect them.
const SHOP_THEME = {
    activeItem: 'bg-[#fff0e6] text-[#ff5500] shadow-[0_-3px_10px_rgba(255,85,0,0.14)]',
    cartButton: 'from-[#ff5500] to-[#ff7700] shadow-[0_10px_25px_rgba(255,85,0,0.5)]',
};
const LAUNDRY_THEME = {
    activeItem: 'bg-blue-50 text-[#0b4fe8] shadow-[0_-3px_10px_rgba(11,79,232,0.14)]',
    cartButton: 'from-[#0636c4] to-[#2f7bff] shadow-[0_10px_25px_rgba(11,79,232,0.5)]',
};

const isRouteActive = (itemPath, currentPath) => {
    if (itemPath === '/') {
        return currentPath === '/' || currentPath === '/offers' || currentPath === '/search';
    }
    if (itemPath === '/categories') {
        return currentPath.startsWith('/categories') || currentPath.startsWith('/category');
    }
    if (itemPath === '/orders') {
        return currentPath.startsWith('/orders') || currentPath.startsWith('/payment-status');
    }
    if (itemPath === '/wallet') {
        return currentPath.startsWith('/wallet');
    }
    if (itemPath === '/profile') {
        return (
            currentPath.startsWith('/profile') ||
            currentPath.startsWith('/addresses') ||
            currentPath.startsWith('/settings') ||
            currentPath.startsWith('/help') ||
            currentPath.startsWith('/support') ||
            currentPath.startsWith('/about') ||
            currentPath.startsWith('/privacy') ||
            currentPath.startsWith('/wishlist') ||
            currentPath.startsWith('/transactions')
        );
    }
    return currentPath === itemPath || (itemPath !== '/' && currentPath.startsWith(itemPath));
};

const BottomNav = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { cartCount } = useCart();
    const { isLaundry } = useCommerceMode();
    const theme = isLaundry ? LAUNDRY_THEME : SHOP_THEME;

    const navItems = [
        { label: 'Home', icon: Home, path: '/' },
        { label: 'Categories', icon: LayoutGrid, path: '/categories' },
        { label: 'Orders', icon: CalendarCheck, path: '/orders' },
        { label: 'Wallet', icon: Wallet, path: '/wallet' },
        { label: 'Account', icon: User, path: '/profile' },
    ];

    return (
        <nav
            className="fixed bottom-0 left-0 right-0 z-[500] px-3 pb-2 md:hidden pointer-events-none"
            style={{ marginBottom: "var(--app-safe-bottom, 0px)" }}
        >
            <div className="relative max-w-lg mx-auto flex items-end rounded-[26px] border border-slate-100 bg-white px-2 py-2 shadow-[0_6px_28px_rgba(15,23,42,0.16)] pointer-events-auto">

                {/* Center Elevated Cart Button (sits high enough to clear a raised active tab) */}
                <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-8 z-20">
                    <motion.button
                        whileTap={{ scale: 0.9 }}
                        onClick={() => navigate(cartCount > 0 ? '/checkout' : '/orders')}
                        className={cn(
                            "w-12 h-12 rounded-full bg-gradient-to-tr text-white flex items-center justify-center border-[3.5px] border-white transition-all cursor-pointer hover:scale-105 active:scale-95",
                            theme.cartButton
                        )}
                        title="View Cart"
                    >
                        <ShoppingCart size={19} className="text-white" strokeWidth={2.3} />
                    </motion.button>
                    {cartCount > 0 && (
                        <div className="absolute -top-1 -right-1 bg-red-500 text-white font-black text-[9px] w-5 h-5 rounded-full border-2 border-white flex items-center justify-center shadow-md pointer-events-none animate-in zoom-in">
                            {cartCount > 99 ? '99+' : cartCount}
                        </div>
                    )}
                </div>

                {/* 5 Icons */}
                {navItems.map((item) => {
                    const isActive = isRouteActive(item.path, location.pathname);

                    return (
                        <Link
                            key={item.path}
                            to={item.path}
                            aria-current={isActive ? "page" : undefined}
                            className="flex flex-1 min-w-0 flex-col items-center gap-1"
                        >
                            <span
                                className={cn(
                                    "flex items-center justify-center rounded-full transition-all duration-200",
                                    isActive
                                        ? cn("-mt-7 h-12 w-12 border-[5px] border-white", theme.activeItem)
                                        : "h-7 w-7 text-slate-500"
                                )}
                            >
                                <item.icon size={21} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
                            </span>
                            <span className={cn("text-[11px] whitespace-nowrap leading-none", isActive ? "text-slate-900 font-extrabold" : "text-slate-500 font-medium")}>
                                {item.label}
                            </span>
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
};

export default BottomNav;

