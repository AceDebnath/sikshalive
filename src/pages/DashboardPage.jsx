import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { supabase, formatInr } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const [enrollments, setEnrollments] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadEnrollments = async () => {
    if (!user?.id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('enrollments')
      .select(
        `
        id,
        batch_id,
        amount_paid,
        utr_number,
        status,
        created_at,
        batches (
          id,
          slug,
          title,
          short_description,
          thumbnail_url,
          schedule_text
        )
      `
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (!error) {
      setEnrollments(data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadEnrollments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-7">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
            Welcome, {profile?.full_name?.split(' ')[0] || 'Student'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Access your approved live classrooms or track pending UPI UTR verifications.
          </p>
        </div>
        <button
          type="button"
          onClick={loadEnrollments}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Status
        </button>
      </div>

      {loading ? (
        <div className="min-h-[40vh] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" />
        </div>
      ) : enrollments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <BookOpen className="w-11 h-11 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-extrabold text-[#0F172A]">No batches enrolled yet</h2>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            Explore our upcoming live batches and enroll with 0% gateway fees using UPI.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
          >
            Browse Live Batches
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {enrollments.map((item) => {
            const batch = item.batches;
            if (!batch) return null;

            const isExpired = batch.ends_at && new Date(batch.ends_at) < new Date();
            const isArchived = batch.is_archived;
            const isAccessible = !isExpired && !isArchived;

            return (
              <div
                key={item.id}
                className={`bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col ${isAccessible ? '' : 'opacity-60'}`}
              >
                <div className="relative aspect-video bg-slate-100">
                  {batch.thumbnail_url ? (
                    <img
                      src={batch.thumbnail_url}
                      alt={batch.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-600 to-indigo-800 flex items-center justify-center p-4 text-white font-extrabold text-center">
                      {batch.title}
                    </div>
                  )}

                  {/* Status badges top-left */}
                  <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                    {item.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[#10B981] text-white shadow">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Enrolled
                      </span>
                    )}
                    {item.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500 text-white shadow">
                        <Clock className="w-3.5 h-3.5" />
                        Verifying UTR
                      </span>
                    )}
                    {item.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-600 text-white shadow">
                        <XCircle className="w-3.5 h-3.5" />
                        UTR Verification Failed
                      </span>
                    )}
                    {isExpired && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500 text-white shadow">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Expired
                      </span>
                    )}
                    {isArchived && !isExpired && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-500 text-white shadow">
                        Archived
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <h2 className="text-lg font-extrabold text-[#0F172A] line-clamp-2">
                    {batch.title}
                  </h2>

                  {batch.schedule_text && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                      <Calendar className="w-3.5 h-3.5 text-[#4F46E5]" />
                      {batch.schedule_text}
                    </p>
                  )}

                  {batch.ends_at && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: isExpired ? '#dc2626' : '#4f46e5' }}>
                      <Calendar className="w-3.5 h-3.5" />
                      {isExpired ? 'Ended' : 'Access Until'}
                      {' '}
                      {new Date(batch.ends_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  )}

                  <div className="mt-3 text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100 flex items-center justify-between">
                    <span>UTR: <strong className="font-mono text-slate-700">{item.utr_number}</strong></span>
                    <span className="font-bold text-slate-700">{formatInr(item.amount_paid)}</span>
                  </div>

                  <div className="mt-5 pt-3 border-t border-slate-100">
                    {item.status === 'approved' && isAccessible && (
                      <Link
                        to={`/classroom/${batch.id}`}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] transition"
                      >
                        Access Classroom
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    )}
                    {item.status === 'approved' && !isAccessible && (
                      <span className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-slate-400 bg-slate-100 border border-slate-200 cursor-not-allowed">
                        {isExpired ? (
                          <>
                            <AlertTriangle className="w-4 h-4" />
                            Batch Expired — Access Ended
                          </>
                        ) : (
                          'Batch Archived — Access Ended'
                        )}
                      </span>
                    )}

                    {item.status === 'pending' && (
                      <div className="w-full text-center px-3 py-2.5 rounded-xl text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200">
                        Verifying UTR — Usually takes 15 mins
                      </div>
                    )}

                    {item.status === 'rejected' && (
                      <Link
                        to={`/checkout/${batch.id}`}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 transition"
                      >
                        Resubmit Correct UTR
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
