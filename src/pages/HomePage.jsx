import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  BookOpen,
} from 'lucide-react';
import { supabase, formatInr } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

export default function HomePage() {
  const { user } = useAuth();
  const [batches, setBatches] = useState([]);
  const [enrollmentMap, setEnrollmentMap] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadCatalog() {
      setLoading(true);
      const { data: batchData, error } = await supabase
        .from('batches')
        .select(
          'id, slug, title, short_description, price_inr, thumbnail_url, schedule_text, is_published, created_at'
        )
        .eq('is_published', true)
        .order('created_at', { ascending: false });

      if (!error && active) {
        setBatches(batchData || []);
      }

      if (user?.id) {
        const { data: myEnrollments } = await supabase
          .from('enrollments')
          .select('batch_id, status')
          .eq('user_id', user.id);

        if (active && myEnrollments) {
          const map = {};
          for (const item of myEnrollments) {
            map[item.batch_id] = item.status;
          }
          setEnrollmentMap(map);
        }
      } else if (active) {
        setEnrollmentMap({});
      }

      if (active) setLoading(false);
    }

    loadCatalog();
    return () => {
      active = false;
    };
  }, [user?.id]);

  return (
    <div>
      {/* Hero Section */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-[#4F46E5] border border-indigo-100">
              <Sparkles className="w-3.5 h-3.5" />
              Live Interactive Batches • Direct UPI Checkout
            </span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0F172A] leading-[1.12]">
              Crack Your Dream Exam with Structured{' '}
              <span className="text-[#4F46E5]">Live Classes</span>
            </h1>
            <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Learn directly from top educators with daily live sessions, structured PDF study
              notes, and distraction-free classrooms — with zero convenience fees.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#batches"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] shadow-sm transition"
              >
                Explore Live Batches
                <ArrowRight className="w-4 h-4" />
              </a>
              <Link
                to={user ? '/dashboard' : '/login'}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold text-[#0F172A] bg-slate-100 hover:bg-slate-200 transition"
              >
                {user ? 'Go to My Classroom' : 'Student Login'}
              </Link>
            </div>
          </div>

          {/* Trust Metrics Strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[
              { icon: Users, label: 'Active Learners', value: '5,000+ Students' },
              { icon: Radio, label: 'Classroom Format', value: 'HD Live + Notes' },
              { icon: ShieldCheck, label: 'Payment Charges', value: '0% UPI Fee' },
              { icon: BookOpen, label: 'Study Material', value: 'PDFs & Updates' },
            ].map((metric) => {
              const Icon = metric.icon;
              return (
                <div
                  key={metric.label}
                  className="flex items-center gap-3 p-3.5 sm:p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80"
                >
                  <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-[#4F46E5]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-extrabold text-[#0F172A] truncate">
                      {metric.value}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{metric.label}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Batch Catalog Grid */}
      <section id="batches" className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-7">
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
              Active Live Batches
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Choose a batch to inspect the full syllabus, schedule, and enrollment details.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {batches.length} {batches.length === 1 ? 'batch' : 'batches'} open for enrollment
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-pulse"
              >
                <div className="aspect-video bg-slate-200" />
                <div className="p-5 space-y-3">
                  <div className="h-5 bg-slate-200 rounded w-3/4" />
                  <div className="h-4 bg-slate-100 rounded w-full" />
                  <div className="h-4 bg-slate-100 rounded w-2/3" />
                  <div className="pt-3 flex justify-between items-center">
                    <div className="h-7 bg-slate-200 rounded w-20" />
                    <div className="h-10 bg-slate-200 rounded-xl w-28" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : batches.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <BookOpen className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-[#0F172A]">No published batches yet</h3>
            <p className="text-sm text-slate-500 mt-1">
              New live cohorts will appear here once published from the Admin Panel.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {batches.map((batch) => {
              const status = enrollmentMap[batch.id];
              const isExpired = batch.ends_at && new Date(batch.ends_at) < new Date();
              const isArchived = batch.is_archived;

              // Don't show archived batches on home page (RLS handles this, but double-check)
              if (isArchived) return null;

              return (
                <article
                  key={batch.id}
                  className={`bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm transition flex flex-col ${
                    isExpired ? 'opacity-60 border-rose-200' : 'hover:shadow-md hover:border-indigo-200'
                  }`}
                >
                  <Link to={`/batch/${batch.slug}`} className="relative block aspect-video bg-slate-100 overflow-hidden">
                    {batch.thumbnail_url ? (
                      <img
                        src={batch.thumbnail_url}
                        alt={batch.title}
                        loading="lazy"
                        className="w-full h-full object-cover hover:scale-[1.03] transition duration-300"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-indigo-600 to-indigo-800 flex items-center justify-center p-6 text-white font-extrabold text-xl text-center">
                        {batch.title}
                      </div>
                    )}

                    {/* Status badges top-left */}
                    <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                      {status === 'approved' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[#10B981] text-white shadow">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Enrolled
                        </span>
                      )}
                      {status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500 text-white shadow">
                          <Clock className="w-3.5 h-3.5" />
                          Verifying UTR
                        </span>
                      )}
                      {isExpired && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500 text-white shadow">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Expired
                        </span>
                      )}
                    </div>
                  </Link>

                  <div className="p-5 flex-1 flex flex-col">
                    {batch.schedule_text && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] mb-2">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{batch.schedule_text}</span>
                      </p>
                    )}

                    <Link to={`/batch/${batch.slug}`}>
                      <h3 className="text-lg font-extrabold text-[#0F172A] hover:text-[#4F46E5] transition line-clamp-2">
                        {batch.title}
                      </h3>
                    </Link>

                    <p className="mt-2 text-sm text-slate-600 line-clamp-2 flex-1">
                      {batch.short_description}
                    </p>

                    {batch.ends_at && (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className={isExpired ? 'text-rose-600' : 'text-indigo-600'}>
                          Ends {new Date(batch.ends_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </p>
                    )}

                    <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div>
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Batch Fee
                        </span>
                        <span className="text-xl font-extrabold text-[#0F172A]">
                          {formatInr(batch.price_inr)}
                        </span>
                      </div>

                      {isExpired ? (
                        <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-rose-600 bg-rose-50 border border-rose-200 cursor-not-allowed">
                          <AlertTriangle className="w-4 h-4" />
                          Batch Expired
                        </span>
                      ) : status === 'approved' ? (
                        <Link
                          to={`/classroom/${batch.id}`}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-[#10B981] hover:bg-emerald-600 transition"
                        >
                          Classroom
                          <ArrowRight className="w-4 h-4" />
                        </Link>
                      ) : (
                        <Link
                          to={`/batch/${batch.slug}`}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] transition"
                        >
                          Explore
                          <ArrowRight className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
