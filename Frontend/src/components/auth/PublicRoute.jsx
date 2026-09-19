import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/**
 * Public Route Component
 * Redirects to dashboard if user is already authenticated
 */
const PublicRoute = ({ children, userType = 'user', redirectTo = null }) => {
  const location = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const checkAuth = () => {
      let tokenKey = 'accessToken';

      switch (userType) {
        case 'vendor':
          tokenKey = 'vendorAccessToken';
          break;
        case 'worker':
          tokenKey = 'workerAccessToken';
          break;
        case 'admin':
          tokenKey = 'adminAccessToken';
          break;
        case 'user':
        default:
          tokenKey = 'accessToken';
          break;
      }

      const token = sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey);

      // Only an access token counts as "logged in" here — the same rule ProtectedRoute and the
      // header's Login button use. A leftover refreshToken alone (access token cleared/expired,
      // refresh token stale) used to count too, so /login instantly redirected back to /home
      // while the header still showed "Login": clicking it looked like it did nothing.
      if (token) {
        setIsAuthenticated(true);
      } else {
        setIsAuthenticated(false);
      }

      setIsLoading(false);
    };

    checkAuth();
  }, [userType]); // ✅ Only re-run if userType changes, NOT on every route change

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-white">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2" style={{ borderColor: '#00a6a6' }}></div>
          <p className="text-gray-600 text-sm">Loading...</p>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    // Determine redirect path
    const defaultRedirects = {
      user: '/user/home',
      vendor: '/vendor/dashboard',
      worker: '/worker/dashboard',
      admin: '/admin/dashboard'
    };

    const redirectPath = redirectTo || defaultRedirects[userType] || '/user/home';
    return <Navigate to={redirectPath} replace />;
  }

  return children;
};

export default PublicRoute;

