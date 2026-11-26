import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { supabase, formatInr } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import UpiQrCheckout from '../components/UpiQrCheckout';

export default function CheckoutPage() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [batch, setBatch] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadCheckout() {
      setLoading(true);
      const [{ data: batchData }, { data: enrData }] = await Promise.all([
        supabase.from('batches').select('*').eq('id', batchId).maybeSingle(),
        supabase
          .from('enrollments')
          .select('*')
          .eq('user_id', user.id)
          .eq('batch_id', batchId)
          .maybeSingle(),
      ]);

      if (!active) return;
      setBatch(batchData || null);
      setEnrollment(enrData || null);
      setLoading(false);
    }

    if (user?.id && batchId) {
      loadCheckout();
    }
    return () => {
      active = false;
    };
  }, [batchId, user?.id]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" />
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Batch not found</h1>
        <Link
          to="/"
          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5]"
        >
          <ArrowLeft className="w-4 h-4" />
          Browse Batches
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <Link
        to={`/batch/${batch.slug}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#4F46E5] mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Batch Details
      </Link>

      {/* Order Summary Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Enrolling In
          </p>
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">{batch.title}</h1>
          {batch.schedule_text && (
            <p className="text-xs text-slate-500 mt-0.5">{batch.schedule_text}</p>
          )}
        </div>
        <div className="sm:text-right">
          <span className="block text-xs font-semibold text-slate-400">Total Payable</span>
          <span className="text-2xl font-extrabold text-[#4F46E5]">
            {formatInr(batch.price_inr)}
          </span>
        </div>
      </div>

      {enrollment?.status === 'approved' ? (
        <div className="bg-white rounded-2xl border border-emerald-200 p-8 text-center">
          <CheckCircle2 className="w-12 h-12 text-[#10B981] mx-auto mb-3" />
          <h2 className="text-xl font-extrabold text-[#0F172A]">You are already enrolled!</h2>
          <p className="text-sm text-slate-600 mt-1">
            Your payment is verified. Head straight to your live classroom.
          </p>
          <Link
            to={`/classroom/${batch.id}`}
            className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white bg-[#10B981] hover:bg-emerald-600"
          >
            Access Classroom
          </Link>
        </div>
      ) : enrollment?.status === 'pending' ? (
        <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center">
          <Clock className="w-12 h-12 text-amber-500 mx-auto mb-3" />
          <h2 className="text-xl font-extrabold text-[#0F172A]">
            Verifying UTR — Usually takes 15 mins
          </h2>
          <p className="text-sm text-slate-600 mt-2">
            We received your UTR{' '}
            <span className="font-mono font-bold text-[#0F172A]">{enrollment.utr_number}</span>.
            Once verified by our team, your classroom will unlock automatically.
          </p>
          <Link
            to="/dashboard"
            className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
          >
            Go to My Classroom Dashboard
          </Link>
        </div>
      ) : (
        <UpiQrCheckout
          batch={batch}
          user={user}
          existingEnrollment={enrollment}
          onSuccess={() => navigate('/dashboard', { replace: true })}
        />
      )}
    </div>
  );
}
