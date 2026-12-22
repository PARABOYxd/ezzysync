import React, { useEffect, useMemo, useState } from 'react';
import { X, Layers, Edit3, Search, Compass, ExternalLink, FileText, Copy, Loader2, Calculator, Building2, Check, Eye, Image as ImageIcon, Send } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';
import { getItineraryImage } from '../../utils/whatsappMessageFormatters';
import { useMobileViewport, scrollFocusedInputIntoView } from '../../hooks/useMobileViewport.js';
import * as hotelService from '../../services/hotelService';

function CatalogQuotationCard({
  q,
  defaultPax,
  chatPickup,
  sendingQuotationId,
  sendingActionType,
  onSendExistingLink,
  onSendExistingPdf,
  onInsertExistingLink,
  onCustomizeExisting,
}) {
  const pickupChoices = useMemo(() => {
    const raw = Array.isArray(q.pickupOptions) ? q.pickupOptions : [];
    const options = raw
      .map((opt, idx) => ({
        key: `pickup-${idx}`,
        label: String(opt?.location || opt?.city || opt?.label || `Option ${idx + 1}`).trim(),
        price: Number(opt?.price || opt?.rate || opt?.amount || 0),
      }))
      .filter((opt) => opt.label && opt.price > 0);
    if (Number(q.priceQuote) > 0) {
      options.unshift({ key: 'base', label: 'Standard / Base', price: Number(q.priceQuote) });
    }
    return options;
  }, [q.pickupOptions, q.priceQuote]);

  const initialKey = useMemo(() => {
    if (chatPickup && pickupChoices.length > 0) {
      const lower = String(chatPickup).toLowerCase();
      const matched = pickupChoices.find((opt) => opt.key !== 'base' && opt.label.toLowerCase().includes(lower));
      if (matched) return matched.key;
    }
    const firstPickup = pickupChoices.find((opt) => opt.key !== 'base');
    return firstPickup ? firstPickup.key : (pickupChoices[0]?.key || 'base');
  }, [chatPickup, pickupChoices]);

  const [selectedPriceKey, setSelectedPriceKey] = useState(initialKey);
  const [pax, setPax] = useState(defaultPax);

  const selectedOption = pickupChoices.find((opt) => opt.key === selectedPriceKey) || pickupChoices[0] || null;
  const perPerson = selectedOption ? Number(selectedOption.price) : Number(q.priceQuote || 0);
  const safePax = Math.max(1, Number.parseInt(pax, 10) || 1);
  const totalAmount = perPerson > 0 ? perPerson * safePax : 0;
  const pricingPayload = perPerson > 0
    ? {
        pax: safePax,
        perPerson,
        total: totalAmount,
        pickupLocation: selectedOption && selectedOption.key !== 'base' ? selectedOption.label : '',
      }
    : null;

  const daysCount = Array.isArray(q.itineraryDays) ? q.itineraryDays.length : 0;
  const nights = daysCount > 1 ? daysCount - 1 : 0;
  const durationText = daysCount > 0 ? `${daysCount}D${nights > 0 ? ` / ${nights}N` : ''}` : 'PDF';
  const hasUploadedPdf = Boolean(q.brochurePdfUrl);
  const sharePref = q.sharePreference || (hasUploadedPdf ? 'uploaded_pdf' : 'crm_link');
  const shareBadge =
    hasUploadedPdf && sharePref === 'uploaded_pdf'
      ? { label: 'Own PDF', cls: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/70' }
      : sharePref === 'crm_pdf'
        ? { label: 'CRM PDF', cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200/70' }
        : { label: 'CRM Link', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200/70' };
  const isSendingThis = sendingQuotationId === (q.id || q.quotationId);

  return (
    <div className="p-2.5 sm:p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800/80 bg-white dark:bg-slate-800/40 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/10 transition-all space-y-2.5 shadow-xs overflow-hidden">
      <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 items-stretch sm:items-center justify-between min-w-0">
        {/* Image & Details */}
        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 w-full min-w-0 sm:flex-1">
          <img
            src={getItineraryImage(q.bannerUrl)}
            alt={q.tripName}
            className="w-14 h-14 sm:w-20 sm:h-20 rounded-xl object-cover shrink-0 border border-slate-100 dark:border-slate-700 shadow-2xs"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2 sm:truncate max-w-full">
                {q.tripName}
              </h4>
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 shrink-0">
                {durationText}
              </span>
              <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border shrink-0 ${shareBadge.cls}`}>
                {shareBadge.label}
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {q.priceQuote > 0 && (
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(q.priceQuote)}
                </span>
              )}
              {q.priceQuote > 0 && <span>•</span>}
              <span className="truncate max-w-full">
                {daysCount > 0
                  ? `${daysCount} Days Timeline`
                  : (q.brochurePdfName || 'Uploaded Brochure PDF')}
              </span>
            </div>
            {q.highlights && q.highlights.length > 0 && (
              <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                ✨ {q.highlights.slice(0, 2).join(' • ')}
              </p>
            )}
          </div>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex items-center flex-wrap gap-1.5 shrink-0 w-full sm:w-auto justify-between sm:justify-end border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Send Quote / Link Button */}
            <button
              type="button"
              disabled={isSendingThis}
              onClick={() => onSendExistingLink(q, pricingPayload)}
              title="Send quote & interactive itinerary link directly on WhatsApp"
              className="px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 shadow-xs transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isSendingThis && sendingActionType === 'link' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <ExternalLink size={12} />
              )}
              <span>{pricingPayload ? 'Send Quote' : 'Send Link'}</span>
            </button>

            {/* Send as PDF */}
            <button
              type="button"
              disabled={isSendingThis || (!hasUploadedPdf && daysCount === 0)}
              onClick={() => onSendExistingPdf(q)}
              title={
                hasUploadedPdf && (sharePref === 'uploaded_pdf' || daysCount === 0)
                  ? `Send uploaded brochure PDF (${q.brochurePdfName || 'brochure.pdf'}) to WhatsApp`
                  : 'Generate PDF from this itinerary and send to WhatsApp'
              }
              className="px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-xl bg-teal-600 hover:bg-teal-500 text-white flex items-center gap-1 shadow-xs transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isSendingThis && sendingActionType === 'pdf' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <FileText size={12} />
              )}
              <span>{hasUploadedPdf && (sharePref === 'uploaded_pdf' || daysCount === 0) ? 'Send Brochure' : 'Send PDF'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            {/* Insert Into Chat */}
            <button
              type="button"
              onClick={() => onInsertExistingLink(q, pricingPayload)}
              title="Paste calculated quote, link & highlights into composer"
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            >
              <Copy size={14} />
            </button>

            {/* Customize in Custom Tab */}
            <button
              type="button"
              onClick={() => onCustomizeExisting(q)}
              title="Edit day-by-day text in custom PDF generator"
              className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-colors cursor-pointer"
            >
              <Edit3 size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* 1-Click Quote Pricing Bar */}
      {(perPerson > 0 || pickupChoices.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 text-[11px] min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-slate-400 shrink-0">
              <Calculator size={12} className="text-emerald-600" />
              Quote:
            </span>
            {pickupChoices.length > 1 ? (
              <select
                value={selectedPriceKey}
                onChange={(e) => setSelectedPriceKey(e.target.value)}
                className="px-2 py-1 text-[11px] sm:text-xs max-w-full min-w-0 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium outline-none focus:border-emerald-500"
              >
                {pickupChoices.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label} ({formatCurrency(opt.price)})
                  </option>
                ))}
              </select>
            ) : selectedOption && selectedOption.key !== 'base' ? (
              <span className="px-2 py-0.5 text-[11px] rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium truncate max-w-full">
                {selectedOption.label}
              </span>
            ) : null}

            <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 shrink-0">
              <span className="text-[11px] text-slate-400 font-medium">Pax</span>
              <button
                type="button"
                onClick={() => setPax((p) => Math.max(1, (Number.parseInt(p, 10) || 1) - 1))}
                className="w-4 h-4 rounded hover:bg-slate-100 dark:hover:bg-slate-700 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                aria-label="Decrease pax"
              >
                -
              </button>
              <input
                type="number"
                min={1}
                max={99}
                value={safePax}
                onChange={(e) => setPax(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
                className="w-7 text-center text-xs font-bold text-slate-800 dark:text-slate-100 bg-transparent outline-none"
              />
              <button
                type="button"
                onClick={() => setPax((p) => Math.min(99, (Number.parseInt(p, 10) || 1) + 1))}
                className="w-4 h-4 rounded hover:bg-slate-100 dark:hover:bg-slate-700 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                aria-label="Increase pax"
              >
                +
              </button>
            </div>
          </div>

          {totalAmount > 0 && (
            <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <span className="text-slate-400">{formatCurrency(perPerson)} × {safePax} =</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-extrabold text-xs">
                {formatCurrency(totalAmount)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ItineraryShareModal({
  open,
  onClose,
  selectedChat,
  itineraryTab,
  setItineraryTab,
  catalogQuotations,
  loadingCatalog,
  catalogSearch,
  setCatalogSearch,
  sendingQuotationId,
  sendingActionType,
  onSendExistingLink,
  onSendExistingPdf,
  onInsertExistingLink,
  onCustomizeExisting,
  itineraryForm,
  setItineraryForm,
  sendingItinerary,
  onSendItinerary,
  onSendStayPhotos,
}) {
  const viewportBox = useMobileViewport();
  const [stayHotels, setStayHotels] = useState([]);
  const [loadingHotels, setLoadingHotels] = useState(false);
  const [selectedHotelId, setSelectedHotelId] = useState('');
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const [stayCaption, setStayCaption] = useState('');
  const [sendingStay, setSendingStay] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);

  useEffect(() => {
    if (!open || itineraryTab !== 'stay') return;
    let active = true;
    setLoadingHotels(true);
    hotelService
      .getHotels()
      .then((list) => {
        if (!active) return;
        const normalized = (list || []).map((h) => {
          const legacyRoomPhotos = (h.rooms_and_rates || []).flatMap((r) =>
            Array.isArray(r?.imageUrls) ? r.imageUrls : r?.imageUrl ? [r.imageUrl] : []
          );
          const gallery = [...new Set([...(Array.isArray(h.gallery_images) ? h.gallery_images : []), ...legacyRoomPhotos])];
          return { ...h, resolvedGallery: gallery };
        });
        normalized.sort((a, b) => (b.resolvedGallery.length - a.resolvedGallery.length) || String(a.name || '').localeCompare(String(b.name || '')));
        setStayHotels(normalized);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingHotels(false);
      });
    return () => {
      active = false;
    };
  }, [open, itineraryTab]);

  useEffect(() => {
    if (!open) {
      setSelectedHotelId('');
      setSelectedPhotos([]);
      setStayCaption('');
      setPreviewPhotoUrl(null);
    }
  }, [open]);

  if (!open) return null;

  const selectedHotel = stayHotels.find((h) => String(h.id) === String(selectedHotelId)) || null;
  const hotelGallery = selectedHotel?.resolvedGallery || [];

  const handleSelectHotel = (hotelId) => {
    setSelectedHotelId(hotelId);
    setPreviewPhotoUrl(null);
    const h = stayHotels.find((x) => String(x.id) === String(hotelId));
    if (h) {
      setSelectedPhotos(h.resolvedGallery || []);
      setStayCaption(`🏨 *${h.name}*${h.city ? `, ${h.city}` : ''}`);
    } else {
      setSelectedPhotos([]);
      setStayCaption('');
    }
  };

  const togglePhoto = (url) => {
    setSelectedPhotos((prev) => (prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]));
  };

  const allSelected = hotelGallery.length > 0 && selectedPhotos.length === hotelGallery.length;

  const handleSendStay = async () => {
    if (!selectedHotel || selectedPhotos.length === 0 || !onSendStayPhotos || sendingStay) return;
    setSendingStay(true);
    try {
      await onSendStayPhotos({
        hotelId: selectedHotel.id,
        photoUrls: selectedPhotos,
        caption: stayCaption.trim(),
      });
    } finally {
      setSendingStay(false);
    }
  };

  const filteredQuotations = catalogQuotations.filter((q) => {
    if (!catalogSearch.trim()) return true;
    const s = catalogSearch.toLowerCase();
    return (
      q.tripName?.toLowerCase().includes(s) ||
      q.quotationId?.toLowerCase().includes(s) ||
      q.customerName?.toLowerCase().includes(s)
    );
  });

  return (
    <div
      style={viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px`, bottom: 'auto' } : undefined}
      onFocusCapture={scrollFocusedInputIntoView}
      className={`fixed ${viewportBox ? 'inset-x-0' : 'inset-0'} z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/80 backdrop-blur-sm animate-in fade-in duration-200 overflow-hidden`}
    >
      <div className={`w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col ${viewportBox ? 'max-h-[96%]' : 'max-h-[90dvh] sm:max-h-[88vh]'}`}>

        {/* Modal Header */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Compass size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">Share Travel Itinerary</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Send link or PDF to +{selectedChat?.phone}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 pt-2 shrink-0 bg-slate-50/30 dark:bg-slate-900/50 gap-1 sm:gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setItineraryTab('catalog')}
            className={`pb-2.5 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              itineraryTab === 'catalog'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Layers size={13} />
            <span>Existing Itineraries</span>
            <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-slate-100 dark:bg-slate-800 font-bold text-slate-600 dark:text-slate-400">
              {catalogQuotations.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setItineraryTab('custom')}
            className={`pb-2.5 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              itineraryTab === 'custom'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Edit3 size={13} />
            <span>Create Custom PDF</span>
          </button>
          <button
            type="button"
            onClick={() => setItineraryTab('stay')}
            className={`pb-2.5 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              itineraryTab === 'stay'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Building2 size={13} />
            <span>Share Stay</span>
          </button>
        </div>

        {/* Modal Body */}
        {itineraryTab === 'stay' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="p-3.5 sm:p-5 space-y-4 flex-1 overflow-y-auto">
              {/* Step 1: Select Hotel (Hotel Name + City) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  1. Select Hotel / Stay
                </label>
                <select
                  value={selectedHotelId}
                  onChange={(e) => handleSelectHotel(e.target.value)}
                  disabled={loadingHotels}
                  className="w-full px-3 py-2 text-[13px] sm:text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">{loadingHotels ? 'Loading hotels...' : '-- Select hotel (Name & City) --'}</option>
                  {stayHotels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {`${h.property_type === 'own' ? '[Own] ' : ''}${h.name}${h.city ? ` — ${h.city}` : ''} (${h.resolvedGallery.length} photo${h.resolvedGallery.length === 1 ? '' : 's'})`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Stay Gallery Picker */}
              {!selectedHotel ? (
                <div className="text-center py-10 px-4 text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <Building2 className="w-9 h-9 mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Choose a hotel above to open its Stay Gallery
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Select all or specific photos, verify, and send directly on WhatsApp without duplicate R2 storage.
                  </p>
                </div>
              ) : hotelGallery.length === 0 ? (
                <div className="text-center py-8 px-4 text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <ImageIcon className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    No photos in {selectedHotel.name} gallery yet
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Upload stay photos once in the Hotels page, then share them with any customer here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      2. Select Photos ({selectedPhotos.length}/{hotelGallery.length})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPhotos(allSelected ? [] : [...hotelGallery])}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                      >
                        {allSelected ? 'Clear All' : 'Select All'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {hotelGallery.map((url, idx) => {
                      const isChecked = selectedPhotos.includes(url);
                      return (
                        <div
                          key={`${url}-${idx}`}
                          onClick={() => togglePhoto(url)}
                          className={`relative aspect-square rounded-xl overflow-hidden border-2 cursor-pointer transition-all group ${
                            isChecked
                              ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                              : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={url} alt={`${selectedHotel.name} ${idx + 1}`} className="w-full h-full object-cover" />
                          <span
                            className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-full flex items-center justify-center border text-white transition ${
                              isChecked
                                ? 'bg-emerald-600 border-emerald-600'
                                : 'bg-black/45 border-white/80'
                            }`}
                          >
                            {isChecked && <Check size={11} />}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewPhotoUrl(url);
                            }}
                            title="Preview photo"
                            className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition cursor-pointer"
                          >
                            <Eye size={12} />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Step 3: Verify & Caption */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      3. Message Caption (Optional)
                    </label>
                    <input
                      type="text"
                      value={stayCaption}
                      onChange={(e) => setStayCaption(e.target.value)}
                      placeholder={`e.g. 🏨 *${selectedHotel.name}*, ${selectedHotel.city}`}
                      className="w-full px-3 py-2 text-[13px] sm:text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}

              {previewPhotoUrl && (
                <div
                  className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
                  onClick={() => setPreviewPhotoUrl(null)}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewPhotoUrl(null)}
                    className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <X size={18} />
                  </button>
                  <img
                    src={previewPhotoUrl}
                    alt="Stay preview"
                    className="max-w-full max-h-[85vh] rounded-xl object-contain"
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              )}
            </div>

            {/* Footer Verify & Send */}
            <div className="px-3.5 py-3 sm:px-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/40 dark:bg-slate-900">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {selectedHotel && selectedPhotos.length > 0
                  ? `Verify: ${selectedPhotos.length} photo${selectedPhotos.length > 1 ? 's' : ''} of ${selectedHotel.name}`
                  : 'Select hotel & photos to send'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedHotel || selectedPhotos.length === 0 || sendingStay}
                  onClick={handleSendStay}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  {sendingStay ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  <span>
                    {sendingStay
                      ? 'Sending...'
                      : `Send${selectedPhotos.length > 0 ? ` (${selectedPhotos.length})` : ''}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : itineraryTab === 'catalog' ? (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col p-3 sm:p-5">
            {/* Search Bar */}
            <div className="relative mb-3 shrink-0">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search itineraries by trip name..."
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-[13px] sm:text-xs placeholder:text-xs rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-slate-200"
              />
              {catalogSearch && (
                <button
                  type="button"
                  onClick={() => setCatalogSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Itinerary List */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden space-y-2.5">
              {loadingCatalog ? (
                <div className="space-y-3 py-4">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="animate-pulse p-3 rounded-2xl border border-slate-100 dark:border-slate-800 flex gap-3">
                      <div className="w-16 h-16 bg-slate-200 dark:bg-slate-800 rounded-xl shrink-0" />
                      <div className="flex-1 space-y-2 py-1">
                        <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
                        <div className="h-3 bg-slate-100 dark:bg-slate-800/60 rounded w-1/3" />
                        <div className="h-3 bg-slate-100 dark:bg-slate-800/40 rounded w-3/4" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredQuotations.length === 0 ? (
                <div className="text-center py-10 px-4 text-slate-400">
                  <Compass className="w-10 h-10 mx-auto mb-2 opacity-40 text-slate-400" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {catalogSearch ? `No itineraries matching "${catalogSearch}"` : 'No itineraries found in catalog'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                    You can create day-by-day plans in the "Itineraries & Quotes" section, or use the "Create Custom PDF" tab right here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setItineraryTab('custom')}
                    className="mt-3 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Create Custom Itinerary PDF
                  </button>
                </div>
              ) : (
                filteredQuotations.map((q) => (
                  <CatalogQuotationCard
                    key={q.quotationId || q.id}
                    q={q}
                    defaultPax={Math.max(1, Number(selectedChat?.lead_travelers || selectedChat?.booking_members || 1))}
                    chatPickup={selectedChat?.booking_pickup || ''}
                    sendingQuotationId={sendingQuotationId}
                    sendingActionType={sendingActionType}
                    onSendExistingLink={onSendExistingLink}
                    onSendExistingPdf={onSendExistingPdf}
                    onInsertExistingLink={onInsertExistingLink}
                    onCustomizeExisting={onCustomizeExisting}
                  />
                ))
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={onSendItinerary} className="p-5 space-y-4 flex-1 overflow-y-auto">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Trip Name
              </label>
              <input
                type="text"
                placeholder="e.g. 5 Days Luxury Goa Vacation"
                value={itineraryForm.tripName}
                onChange={(e) => setItineraryForm({ ...itineraryForm, tripName: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Day-by-Day Itinerary Text
                </label>
                <span className="text-[10px] text-slate-400">Supports "Day 1: Title" & bullet points</span>
              </div>
              <textarea
                rows={7}
                placeholder="Day 1: Arrival & Sunset Beach Club&#10;Check-in to resort, welcome drinks and private sunset dinner.&#10;&#10;Day 2: Private Yacht Cruise&#10;Dolphin spotting and secluded island barbecue..."
                value={itineraryForm.itineraryText}
                onChange={(e) => setItineraryForm({ ...itineraryForm, itineraryText: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500 leading-relaxed"
                required
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setItineraryTab('catalog')}
                className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <Layers size={13} />
                <span>Back to Catalog</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingItinerary}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  {sendingItinerary && <Loader2 size={13} className="animate-spin" />}
                  <span>{sendingItinerary ? 'Generating & Sending PDF...' : 'Send PDF via WhatsApp'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
