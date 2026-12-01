import React from "react";
import { Outlet, useLocation } from "react-router-dom";
import DriverBottomNav from "../components/DriverBottomNav";

const HIDE_NAV_PREFIXES = ["/driver/auth", "/driver/verification"];

const DriverLayout = () => {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, "");
  const showBottomNav = !HIDE_NAV_PREFIXES.some((prefix) => path.startsWith(prefix));

  return (
    <div className="min-h-screen bg-slate-50/70">
      <div className="mx-auto max-w-lg min-h-screen bg-white shadow-sm flex flex-col">
        <main className={showBottomNav ? "flex-1 pb-24" : "flex-1"}>
          <Outlet />
        </main>
        {showBottomNav && <DriverBottomNav />}
      </div>
    </div>
  );
};

export default DriverLayout;
