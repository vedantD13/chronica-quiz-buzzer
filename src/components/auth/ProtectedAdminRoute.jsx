import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { BrandMark } from '../ui/BrandLogo';

export function ProtectedAdminRoute({ children }) {
  const { isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-parchment flex flex-col items-center justify-center gap-3 text-navy">
        <BrandMark size={52} className="animate-pulse" />
        <p className="font-heritage text-lg font-semibold">Verifying Chronica Credentials…</p>
      </div>
    );
  }

  if (!isAdmin) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }

  return children;
}
