import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, LayoutGrid, CalendarCheck, User, ShoppingCart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCart } from '../../context/CartContext';

// Class names are written out in full so Tailwind can detect them.
const SHOP_THEME = {
    activeItem: 'bg-[#fff0e6] text-[#ff5500] shadow-[0_-3px_10px_rgba(255,85,0,0.14)]',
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
    const { cartCount } = useCart();
    const theme = SHOP_THEME;

    const navItems = [
        { label: 'Home', icon: Home, path: '/' },
        { label: 'Categories', icon: LayoutGrid, path: '/categories' },
        { label: 'Cart', icon: ShoppingCart, path: '/checkout', badge: cartCount },
        { label: 'Orders', icon: CalendarCheck, path: '/orders' },
        { label: 'Account', icon: User, path: '/profile' },
    ];

    return (
        <nav
            className="fixed bottom-0 left-0 right-0 z-[500] px-3 pb-2 md:hidden pointer-events-none"
            style={{ marginBottom: "var(--app-safe-bottom, 0px)" }}
        >
            <div className="relative max-w-lg mx-auto flex items-end rounded-[26px] border border-slate-100 bg-white px-2 py-2 shadow-[0_6px_28px_rgba(15,23,42,0.16)] pointer-events-auto">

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
                                    "relative flex items-center justify-center rounded-full transition-all duration-200",
                                    isActive
                                        ? cn("-mt-7 h-12 w-12 border-[5px] border-white", theme.activeItem)
                                        : "h-7 w-7 text-slate-500"
                                )}
                            >
                                <item.icon size={21} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
                                {item.badge > 0 && (
                                    <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black leading-none flex items-center justify-center border-2 border-white">
                                        {item.badge > 99 ? '99+' : item.badge}
                                    </span>
                                )}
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

