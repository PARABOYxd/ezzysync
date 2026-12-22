import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';

/** Route guard for agency-admin pages the sidebar hides from team members. */
export default function RequireAdmin({ children }) {
  const { user } = useAuth();
  if ((user?.role || 'ADMIN') !== 'ADMIN') return <Navigate to="/dashboard" replace />;
  return children;
}
