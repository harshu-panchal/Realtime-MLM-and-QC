import React, { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ROLES, setActiveRole } from "@core/auth/activeRoleStore";
import DriverLayout from "../layout/DriverLayout";
import DriverJobs from "../pages/DriverJobs";
import DriverHistory from "../pages/DriverHistory";
import DriverProfile from "../pages/DriverProfile";
import DriverVerification from "../pages/DriverVerification";

const DriverModule = () => {
  useEffect(() => {
    setActiveRole(ROLES.DRIVER);
  }, []);

  return (
    <Routes>
      <Route element={<DriverLayout />}>
        <Route path="jobs" element={<DriverJobs />} />
        <Route path="history" element={<DriverHistory />} />
        <Route path="profile" element={<DriverProfile />} />
        <Route path="verification" element={<DriverVerification />} />
        <Route path="/" element={<Navigate to="jobs" replace />} />
        <Route path="*" element={<Navigate to="jobs" replace />} />
      </Route>
    </Routes>
  );
};

export default DriverModule;
