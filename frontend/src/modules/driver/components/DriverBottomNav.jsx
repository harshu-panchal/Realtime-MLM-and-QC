import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Truck, ReceiptText, User } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { label: "Jobs", path: "/driver/jobs", Icon: Truck },
  { label: "History", path: "/driver/history", Icon: ReceiptText },
  { label: "Profile", path: "/driver/profile", Icon: User },
];

const DriverBottomNav = () => {
  const location = useLocation();
  const currentPath = location.pathname.replace(/\/$/, "") || "/driver/jobs";

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 px-4 pb-3 pointer-events-none"
      style={{ marginBottom: "var(--app-safe-bottom, 0px)" }}
    >
      <div className="mx-auto max-w-lg flex items-end rounded-[26px] border border-slate-100 bg-white px-4 py-2.5 shadow-[0_8px_30px_rgba(15,23,42,0.12)] pointer-events-auto">
        {TABS.map(({ label, path, Icon }) => {
          const isActive =
            currentPath === path ||
            (path === "/driver/jobs" && currentPath === "/driver") ||
            (path === "/driver/profile" && currentPath.startsWith("/driver/verification"));

          return (
            <Link
              key={path}
              to={path}
              aria-current={isActive ? "page" : undefined}
              className="flex flex-1 flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "flex items-center justify-center rounded-full transition-all duration-200",
                  isActive
                    ? "-mt-7 h-12 w-12 border-[5px] border-white bg-blue-50 text-[#0b4fe8] shadow-[0_-2px_10px_rgba(11,79,232,0.16)]"
                    : "h-7 w-7 text-slate-500",
                )}
              >
                <Icon size={20} strokeWidth={isActive ? 2.4 : 2} />
              </span>
              <span
                className={cn(
                  "text-[11px] leading-none",
                  isActive ? "font-extrabold text-slate-900" : "font-medium text-slate-500",
                )}
              >
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default DriverBottomNav;
