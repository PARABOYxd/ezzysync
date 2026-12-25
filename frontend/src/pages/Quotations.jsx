import React, { useEffect, useState, useCallback } from 'react';
import { copyText } from '../utils/clipboard.js';
import { Plus, Search, Link2, Check, Trash2, Edit, CopyPlus, FileText, Download, Lock } from 'lucide-react';
import * as quotationService from '../services/quotationService';
import { formatCurrency } from '../utils/formatters';
import { useToast } from '../hooks/useToast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { usePermission } from '../hooks/usePermission.js';
import { usePlanStatus } from '../hooks/usePlanStatus.js';
import { triggerDirectDownload } from '../utils/fileDownload.js';
import QuotationFormModal from '../components/quotation/QuotationFormModal.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Pagination from '../components/common/Pagination.jsx';
import Input from '../components/ui/Input.jsx';
import { API_BASE_URL } from '../services/api';
import { joinDetails, missingAiDetails } from '../utils/itineraryAiDetails.js';

const getItineraryImage = (bannerUrl) => {
  if (bannerUrl) {
    if (bannerUrl.includes('/uploads/')) {
      const relativePath = bannerUrl.substring(bannerUrl.indexOf('/uploads/'));
      const backendRoot = API_BASE_URL.replace('/api', '');
      return `${backendRoot}${relativePath}`;
    }
    return bannerUrl;
  }
  // Default gorgeous nature cover image
  return 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=800&q=80';
};

export default function Quotations() {
  const canCreate = usePermission('quotations', 'create');
  const canEdit = usePermission('quotations', 'update');
  const canDelete = usePermission('quotations', 'delete');
  const [quotations, setQuotations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  const [filters, setFilters] = useState({
    search: '', page: 1, limit: 20,
  });

  const [pagination, setPagination] = useState({
    totalCount: 0, totalPages: 1, currentPage: 1, limit: 20,
  });

  const [searchInput, setSearchInput] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const toast = useToast();

  const load = useCallback(() => {
    setLoading(true);
    quotationService
      .getQuotations(filters)
      .then((data) => {
        setQuotations(data.quotations || []);
        setPagination(data.pagination || { totalCount: 0, totalPages: 1, currentPage: 1, limit: 10 });
      })
      .catch(() => toast.error('Could not load quotations.'))
      .finally(() => setLoading(false));
  }, [filters, toast]);

  useEffect(load, [load]);

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setFilters((prev) => {
        if (prev.search === searchInput) return prev;
        return { ...prev, search: searchInput, page: 1 };
      });
    }, 400);
    return () => clearTimeout(handler);
  }, [searchInput]);

  const copyPreviewLink = async (uuid, qId) => {
    const link = `${window.location.origin}/quote-preview/${uuid}`;
    if (!(await copyText(link))) {
      toast.error(`Could not copy automatically. The link is: ${link}`);
      return;
    }
    setCopiedId(qId);
    toast.success('Preview link copied to clipboard!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDuplicate = (quotationId) => {
    const q = quotations.find(qt => qt.quotationId === quotationId);
    if (!q) return;

    const duplicated = {
      ...q,
      tripName: `${q.tripName} - Copy`,
    };
    
    // Remove identifiers so it's treated as a new record
    delete duplicated.id;
    delete duplicated.quotationId;
    delete duplicated.createdAt;
    delete duplicated.updatedAt;
    // The copy is a new trip, not another one for the same customer.
    delete duplicated.customerId;
    delete duplicated.customerName;
    delete duplicated.phone;
    delete duplicated.email;
    delete duplicated.validUntil;

    setEditingQuotation(duplicated);
    setFormOpen(true);
  };

  const [downloadingId, setDownloadingId] = useState(null);
  const { isExpired, isTrial, plan, limits, usage: planUsage, refresh: refreshPlan } = usePlanStatus();

  const hasServerQuota = limits?.maxPdfDownloads !== undefined && limits?.maxPdfDownloads !== null;
  // Any live plan or trial: the server's plan status decides, not a list of
  // plan ids that goes stale whenever a plan is added.
  const isPaidPlan = Boolean(
    !isExpired && (isTrial || (plan?.id && plan.id !== 'FREE' && plan.id !== 'EXPIRED') || limits?.canUseAi)
  );
  const pdfLimit = hasServerQuota ? Number(limits.maxPdfDownloads) : (isPaidPlan ? null : 0);
  const pdfUsed = Number(planUsage?.pdfDownloads ?? 0);
  const pdfLocked = Boolean(isExpired) || (hasServerQuota ? pdfLimit === 0 : !isPaidPlan);

  const handleDownloadPdf = async (q) => {
    if (pdfLocked) {
      toast.error('Branded itinerary PDF downloads need an active plan.');
      return;
    }
    if (pdfLimit !== null && pdfLimit > 0 && pdfUsed >= pdfLimit) {
      toast.error(`Monthly PDF download limit reached (${pdfUsed}/${pdfLimit}). Wait until ${planUsage?.pdfDownloadsResetOn || 'next month'} or upgrade your plan.`);
      return;
    }
    setDownloadingId(q.quotationId);
    try {
      const { downloadUrl, fileName } = await quotationService.getQuotationPdfDownloadUrl(q.quotationId);
      triggerDirectDownload(downloadUrl, fileName);
      setTimeout(() => refreshPlan(), 1600);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Could not download itinerary PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await quotationService.deleteQuotation(deleteTarget.quotationId);
      toast.success('Quotation deleted.');
      load();
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete quotation.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <span>Quotations &amp; Itineraries</span>
            {!loading && (
              <span className="text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 font-semibold px-2 py-0.5 rounded-full">
                {pagination.totalCount ?? quotations.length}
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Create day-by-day travel itineraries, copy customer preview links, and export branded PDFs.
          </p>
        </div>
        {canCreate && (
          <button
            className="btn-primary self-start sm:self-auto"
            onClick={() => {
              setEditingQuotation(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} /> Create Quotation / Itinerary
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="w-full sm:max-w-xs">
          <Input
            icon={Search}
            placeholder="Search quotations…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">
          {limits && (
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-xl border ${
                pdfLocked
                  ? 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800'
                  : pdfLimit !== null && pdfLimit > 0 && pdfUsed >= pdfLimit
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-teal-50/70 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-900'
              }`}
              title="Monthly branded CRM PDF download allowance"
            >
              {pdfLocked ? <Lock size={12} /> : <Download size={12} />}
              {pdfLocked
                ? 'PDF Export: Paid Plans'
                : pdfLimit === null
                  ? 'PDF Export: Active'
                  : `PDF Exports: ${pdfUsed} / ${pdfLimit === -1 ? '∞' : pdfLimit}`}
            </span>
          )}
        </div>
      </div>

      {/* ── CARD GRID LAYOUT ── */}
      {loading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="animate-pulse bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm h-72">
              <div className="bg-slate-100 dark:bg-zinc-800 w-full aspect-[16/10]" />
              <div className="p-5 space-y-3">
                <div className="h-4 bg-slate-100 dark:bg-zinc-800 rounded w-2/3" />
                <div className="h-3 bg-slate-100 dark:bg-zinc-800 rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : quotations.length === 0 ? (
        <EmptyState
          title="No itineraries found"
          message="Click 'Create Quotation / Itinerary' to draft your first day-by-day plan."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
            {quotations.map((q) => {
              const nights = q.itineraryDays?.length > 1 ? q.itineraryDays.length - 1 : 0;
              const durationText = `${q.itineraryDays?.length || 1}D${nights > 0 ? ` / ${nights}N` : ''}`;
              const isCopied = copiedId === q.quotationId;
              const iconBtn = 'group/tip relative h-9 flex-1 flex items-center justify-center gap-1 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-800 dark:hover:text-zinc-100 transition disabled:opacity-50 cursor-pointer';
              const tipCls = 'pointer-events-none absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 dark:bg-zinc-700 px-2 py-1 text-[10px] font-semibold text-white opacity-0 group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100 transition-opacity shadow-md z-20';
              return (
                <div key={q.quotationId} className="group flex flex-col bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md transition-shadow">
                  {/* Cover, with how long the trip is and where the quote stands */}
                  <div className="relative w-full aspect-[16/10] overflow-hidden rounded-t-2xl bg-slate-100 dark:bg-zinc-800">
                    <img
                      src={getItineraryImage(q.bannerUrl)}
                      alt=""
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <span className="absolute top-2.5 left-2.5 text-[11px] font-bold text-white bg-black/55 backdrop-blur-sm px-2 py-0.5 rounded-md">
                      {q.itineraryDays?.length > 0 ? durationText : 'PDF'}
                    </span>
                    {q.brochurePdfUrl && (
                      <a
                        href={getItineraryImage(q.brochurePdfUrl)}
                        target="_blank"
                        rel="noreferrer"
                        title={`View Brochure PDF (${q.brochurePdfName || 'brochure.pdf'})`}
                        className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 text-[10px] font-bold text-white bg-teal-700/90 hover:bg-teal-600 backdrop-blur-sm px-2 py-0.5 rounded-md shadow-xs transition"
                      >
                        <FileText size={11} />
                        {q.sharePreference === 'uploaded_pdf' ? 'Own PDF' : 'PDF Attached'}
                      </a>
                    )}
                    {!q.brochurePdfUrl && q.sharePreference === 'crm_pdf' && (
                      <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 text-[10px] font-bold text-white bg-indigo-700/85 backdrop-blur-sm px-2 py-0.5 rounded-md">
                        <FileText size={11} />
                        CRM PDF
                      </span>
                    )}
                  </div>

                  {/* Name and price get the room: the price used to share a
                      footer strip with five icons and was cut off. */}
                  <div className="p-4 flex-1 flex flex-col gap-2">
                    <h4 className="font-semibold text-sm text-slate-800 dark:text-zinc-100 leading-snug line-clamp-2" title={q.tripName}>
                      {q.tripName}
                    </h4>
                    {q.brochurePdfUrl && missingAiDetails(q).length > 0 && (
                      <p
                        title="AI can send this PDF but cannot answer customers about these details. Edit the itinerary to fill them."
                        className="text-[11px] font-medium text-amber-800 dark:text-amber-300"
                      >
                        AI details missing: {joinDetails(missingAiDetails(q))}
                      </p>
                    )}
                    <div className="mt-auto flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
                          {Number(q.priceQuote) > 0 ? formatCurrency(q.priceQuote) : <span className="text-sm font-medium text-slate-400">No price set</span>}
                        </p>
                        {q.customerName && q.customerName !== 'TBD' && (
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{q.customerName}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-0.5 px-2 py-1.5 border-t border-slate-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => copyPreviewLink(q.id, q.quotationId)}
                      className={`${iconBtn} ${isCopied ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 font-semibold' : ''}`}
                      title="Copy customer link"
                      aria-label={`Copy the customer link for ${q.tripName}`}
                    >
                      {isCopied ? (
                        <>
                          <Check size={14} className="text-emerald-600 shrink-0" />
                          <span className="text-[10px] font-bold">Copied!</span>
                        </>
                      ) : (
                        <Link2 size={15} />
                      )}
                      <span className={tipCls}>{isCopied ? 'Link Copied!' : 'Copy Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(q)}
                      disabled={downloadingId === q.quotationId}
                      className={`${iconBtn} ${pdfLocked ? 'opacity-60' : ''}`}
                      title={
                        pdfLocked
                          ? 'PDF download needs an active plan'
                          : pdfLimit === null
                            ? 'Download Branded Itinerary PDF'
                            : `Download Branded Itinerary PDF (${pdfUsed}/${pdfLimit === -1 ? '∞' : pdfLimit} used)`
                      }
                      aria-label={`Download PDF for ${q.tripName}`}
                    >
                      {pdfLocked ? <Lock size={14} /> : <Download size={15} className={downloadingId === q.quotationId ? 'animate-bounce text-brand-600' : ''} />}
                      <span className={tipCls}>{pdfLocked ? 'Upgrade for PDF' : 'Download PDF'}</span>
                    </button>
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => handleDuplicate(q.quotationId)}
                        className={iconBtn}
                        title="Duplicate itinerary"
                        aria-label={`Duplicate ${q.tripName}`}
                      >
                        <CopyPlus size={15} />
                        <span className={tipCls}>Duplicate</span>
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuotation(q);
                          setFormOpen(true);
                        }}
                        className={iconBtn}
                        title="Edit itinerary"
                        aria-label={`Edit ${q.tripName}`}
                      >
                        <Edit size={15} />
                        <span className={tipCls}>Edit</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(q)}
                        className="group/tip relative h-9 px-2.5 ml-1 border-l border-slate-100 dark:border-zinc-800 flex items-center justify-center rounded-r-lg text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 transition cursor-pointer"
                        title="Delete quotation"
                        aria-label={`Delete ${q.tripName}`}
                      >
                        <Trash2 size={15} />
                        <span className={tipCls}>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!loading && (
        <Pagination
          currentPage={filters.page}
          totalPages={pagination.totalPages}
          totalCount={pagination.totalCount}
          limit={filters.limit}
          itemName="quotations"
          onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      <QuotationFormModal
        open={formOpen}
        quotation={editingQuotation}
        allQuotations={quotations}
        onClose={() => setFormOpen(false)}
        onSaved={load}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete quotation?"
        message={`This will delete the itinerary for "${deleteTarget?.customerName}". This action cannot be undone.`}
      />
    </div>
  );
}
