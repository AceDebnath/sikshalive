import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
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
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingCerts, setLoadingCerts] = useState(true);

  // Realtime subscription ref
  const enrollmentChannelRef = useRef(null);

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
          schedule_text,
          ends_at,
          is_archived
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

  const loadCertificates = async () => {
    if (!user?.id) return;
    setLoadingCerts(true);
    const { data, error } = await supabase
      .from('certificates')
      .select(
        `
        id,
        certificate_number,
        issued_at,
        pdf_url,
        verified,
        criteria_json,
        batches (
          id,
          title,
          thumbnail_url
        )
      `
      )
      .eq('user_id', user.id)
      .order('issued_at', { ascending: false });

    if (!error) {
      setCertificates(data || []);
    }
    setLoadingCerts(false);
  };

  // Setup realtime subscription for enrollments
  const setupRealtimeSubscription = () => {
    if (!user?.id) return;

    // Clean up existing subscription
    if (enrollmentChannelRef.current) {
      supabase.removeChannel(enrollmentChannelRef.current);
    }

    const channel = supabase
      .channel(`student_enrollments_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'enrollments',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          console.log('Realtime enrollment change:', payload);
          
          if (payload.eventType === 'INSERT') {
            // Fetch the full enrollment with batch data
            supabase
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
                  schedule_text,
                  ends_at,
                  is_archived
                )
              `
              )
              .eq('id', payload.new.id)
              .single()
              .then(({ data, error }) => {
                if (!error && data) {
                  setEnrollments((prev) => {
                    // Avoid duplicates
                    if (prev.some((e) => e.id === data.id)) return prev;
                    return [data, ...prev];
                  });
                }
              });
          } else if (payload.eventType === 'UPDATE') {
            // Update the enrollment in local state
            setEnrollments((prev) =>
              prev.map((item) =>
                item.id === payload.new.id
                  ? { ...item, status: payload.new.status, amount_paid: payload.new.amount_paid }
                  : item
              )
            );
          } else if (payload.eventType === 'DELETE') {
            setEnrollments((prev) => prev.filter((e) => e.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    enrollmentChannelRef.current = channel;
  };

  // Setup realtime for certificates
  const setupCertificateSubscription = () => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`student_certificates_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'certificates',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          console.log('New certificate:', payload);
          // Fetch full certificate with batch data
          supabase
            .from('certificates')
            .select(
              `
              id,
              certificate_number,
              issued_at,
              pdf_url,
              verified,
              criteria_json,
              batches (
                id,
                title,
                thumbnail_url
              )
            `
            )
            .eq('id', payload.new.id)
            .single()
            .then(({ data, error }) => {
              if (!error && data) {
                setCertificates((prev) => {
                  if (prev.some((c) => c.id === data.id)) return prev;
                  return [data, ...prev];
                });
              }
            });
        }
      )
      .subscribe();

    return channel;
  };

  useEffect(() => {
    loadEnrollments();
    loadCertificates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Setup realtime subscriptions when user is loaded
  useEffect(() => {
    if (!user?.id) return;
    
    const enrollmentChannel = setupRealtimeSubscription();
    const certificateChannel = setupCertificateSubscription();

    return () => {
      if (enrollmentChannel) supabase.removeChannel(enrollmentChannel);
      if (certificateChannel) supabase.removeChannel(certificateChannel);
    };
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

      {/* Certificates Section */}
      {!loadingCerts && certificates.length > 0 && (
        <div className="mt-10">
          <h2 className="text-xl font-extrabold text-[#0F172A] mb-4 flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" />
            Your Certificates
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {certificates.map((cert) => {
              const batch = cert.batches;
              return (
                <div key={cert.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                  <div className="relative aspect-video bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center">
                    <Award className="w-16 h-16 text-white/30" />
                    {batch?.thumbnail_url && (
                      <img
                        src={batch.thumbnail_url}
                        alt={batch.title}
                        className="absolute inset-0 w-full h-full object-cover opacity-20"
                      />
                    )}
                  </div>
                  <div className="p-5 flex-1 flex flex-col">
                    <h3 className="text-lg font-extrabold text-[#0F172A]">
                      {batch?.title || 'Course Completion'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 font-mono">
                      Certificate ID: {cert.certificate_number}
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Issued: {new Date(cert.issued_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                    {cert.criteria_json && (
                      <p className="mt-2 text-xs text-slate-600 line-clamp-2">
                        {JSON.stringify(cert.criteria_json)}
                      </p>
                    )}
                    <div className="mt-5 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                      {cert.pdf_url && (
                        <a
                          href={cert.pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] transition"
                        >
                          <Award className="w-3.5 h-3.5" />
                          Download PDF
                        </a>
                      )}
                      <button
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100"
                        onClick={() => navigator.clipboard.writeText(cert.certificate_number)}
                      >
                        Copy Certificate ID
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!loadingCerts && certificates.length === 0 && !loading && enrollments.length > 0 && (
        <div className="mt-10 text-center">
          <Award className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <p className="text-sm text-slate-600">No certificates earned yet.</p>
          <p className="text-xs text-slate-500 mt-1">Complete a batch with approved enrollment to earn your certificate.</p>
        </div>
      )}
    </div>
  );
}