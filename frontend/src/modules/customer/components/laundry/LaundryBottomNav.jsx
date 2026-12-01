import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Home, ReceiptText, Users, Wallet, User } from "lucide-react";
import { useSettings } from "@core/context/SettingsContext";
import { cn } from "@/lib/utils";
import { shareApp } from "./shareApp";

// Floating bottom navigation used while the app is in Laundry mode.
const NAV_ITEMS = [
  { label: "Home", icon: Home, path: "/" },
  { label: "Orders", icon: ReceiptText, path: "/orders" },
  { label: "Refer", icon: Users }, // no referral page yet: opens the share sheet
  { label: "Wallet", icon: Wallet, path: "/wallet" },
  { label: "Account", icon: User, path: "/profile" },
];

const LaundryBottomNav = () => {
  const { pathname } = useLocation();
  const { settings } = useSettings();

  return (
    <nav
      className="fixed left-0 right-0 bottom-0 z-[500] px-3 pb-2 md:hidden pointer-events-none"
      style={{ marginBottom: "var(--app-safe-bottom, 0px)" }}
    >
      <div className="pointer-events-auto mx-auto flex max-w-lg items-end rounded-[26px] border border-slate-100 bg-white px-2 pt-2 pb-2 shadow-[0_6px_28px_rgba(15,23,42,0.16)]">
        {NAV_ITEMS.map(({ label, icon: Icon, path }) => {
          const isActive = path === "/" ? pathname === "/" : Boolean(path) && pathname.startsWith(path);
          const content = (
            <>
              <span
                className={cn(
                  "flex items-center justify-center rounded-full transition-all",
                  isActive
                    ? "-mt-7 h-12 w-12 border-[5px] border-white bg-blue-50 text-[#0b4fe8] shadow-[0_-3px_10px_rgba(15,23,42,0.08)]"
                    : "h-7 w-7 text-slate-500",
                )}
              >
                <Icon size={21} strokeWidth={isActive ? 2.4 : 2} />
              </span>
              <span className={cn("text-[11px] leading-none", isActive ? "font-extrabold text-slate-900" : "font-medium text-slate-500")}>
                {label}
              </span>
            </>
          );
          const itemClass = "flex min-w-0 flex-1 flex-col items-center gap-1";

          return path ? (
            <Link key={label} to={path} className={itemClass} aria-current={isActive ? "page" : undefined}>
              {content}
            </Link>
          ) : (
            <button key={label} type="button" onClick={() => shareApp(settings?.appName)} className={itemClass}>
              {content}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default LaundryBottomNav;
