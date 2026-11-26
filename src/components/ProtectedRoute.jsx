import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function ProtectedRoute({ children, requireAdmin = false }) {
  const { user, profile, loading, isAdmin, verifySessionLock } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [verifying, setVerifying] = useState(true);
  const [sessionValid, setSessionValid] = useState(true);

  useEffect(() => {
    let active = true;

    async function checkLock() {
      if (loading) return;
      if (!user) {
        if (active) setVerifying(false);
        return;
      }
      setVerifying(true);
      const valid = await verifySessionLock(user.id);
      if (active) {
        setSessionValid(valid);
        setVerifying(false);
      }
    }

    checkLock();
    return () => {
      active = false;
    };
  }, [loading, user, location.pathname, verifySessionLock]);

  useEffect(() => {
    if (!loading && !verifying && user && requireAdmin && profile && !isAdmin) {
      showToast('Admin access required to open this page.', 'warning');
    }
  }, [loading, verifying, user, requireAdmin, profile, isAdmin, showToast]);

  if (loading || verifying) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" />
        <p className="text-sm font-medium">Verifying secure session…</p>
      </div>
    );
  }

  if (!user || !sessionValid) {
    const redirectTo = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirectTo}`} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
