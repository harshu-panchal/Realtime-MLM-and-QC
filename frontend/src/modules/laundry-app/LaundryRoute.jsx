import React, { Suspense, useEffect } from 'react'
import ProtectedRoute from '@core/guards/ProtectedRoute'
import { setActiveRole, ROLES } from '@core/auth/activeRoleStore'

const LaundryApp = React.lazy(() => import('./LaundryApp.jsx'))

const loading = <div className="flex h-screen items-center justify-center text-sm text-slate-500">Loading laundry...</div>

/** /laundry/* — needs the shop's customer login. */
export default function LaundryRoute() {
  useEffect(() => {
    setActiveRole(ROLES.CUSTOMER)
  }, [])

  return (
    <ProtectedRoute>
      <Suspense fallback={loading}>
        <LaundryApp />
      </Suspense>
    </ProtectedRoute>
  )
}
