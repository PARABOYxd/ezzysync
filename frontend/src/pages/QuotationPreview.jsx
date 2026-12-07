import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as quotationService from '../services/quotationService';
import { API_BASE_URL } from '../services/api';
import { formatCurrency } from '../utils/formatters';
import { Plane, ChevronDown, CheckCircle2, XCircle, MapPin, ShieldCheck, Calendar, CalendarDays, Sparkles, Navigation, Users, FileText, Home, Utensils, Camera, X } from 'lucide-react';
import { useToast } from '../hooks/useToast.jsx';

const resolveMediaUrl = (url) => {
  if (!url) return '';
  if (url.includes('/uploads/')) {
    const relativePath = url.substring(url.indexOf('/uploads/'));
    return `${API_BASE_URL.replace('/api', '')}${relativePath}`;
  }
  return url;
};

export default function QuotationPreview() {
  const { uuid } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedDay, setExpandedDay] = useState(1);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const toast = useToast();

  useEffect(() => {
    quotationService
      .getQuotationPublic(uuid)
      .then((res) => {
        // res contains { quotation, settings }
        setData(res);
        if (res.quotation?.status === 'Accepted') setAccepted(true);
      })
      .catch((err) => {
        setErrorMsg(err.response?.data?.message || 'Could not load itinerary details.');
      })
      .finally(() => setLoading(false));
  }, [uuid]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col justify-center items-center bg-slate-50 text-slate-500 gap-3">
        <span className="loading loading-spinner text-brand-600" />
        <p className="text-xs font-medium">Loading your personalized itinerary plan...</p>
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="min-h-screen flex flex-col justify-center items-center bg-slate-50 text-slate-500 p-4">
        <div className="card max-w-md w-full text-center space-y-4">
          <h2 className="text-red-500 font-bold text-lg">Error Loading Plan</h2>
          <p className="text-sm text-slate-400">{errorMsg || 'This itinerary link is invalid or expired.'}</p>
        </div>
      </div>
    );
  }

  const { quotation, settings } = data;
  const brandColor = settings.invoiceAccentColor || '#0f766e';
  const days = quotation.itineraryDays?.length || 0;

  const handleAccept = async () => {
    setAccepting(true);
    try {
      await quotationService.acceptQuotationPublic(quotation.quotationId, quotation.tenantId);
      setAccepted(true);
      toast.success('Thank you! Your trip is confirmed.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not confirm this itinerary. Please contact us directly.');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white pb-20 font-sans">
      {/* Top Navbar */}
      <div className="absolute top-0 left-0 right-0 z-10 px-4 sm:px-6 py-4 flex items-center justify-between">
        {settings.companyLogoUrl ? (
          <img
            src={settings.companyLogoUrl}
            alt={settings.companyName || 'Logo'}
            className="h-11 sm:h-12 w-auto max-w-[170px] object-contain rounded-xl drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]"
          />
        ) : (
          <div className="h-10 flex items-center gap-2 font-bold text-white text-base sm:text-lg bg-black/35 px-3 py-1.5 rounded-xl backdrop-blur-md">
            <Plane size={18} />
            {settings.companyName || 'EzzySync Travels'}
          </div>
        )}
      </div>

      {/* Branded Hero Header */}
      <header
        className="relative overflow-hidden py-24 text-center px-4"
        style={{ 
          background: quotation.bannerUrl 
            ? `linear-gradient(to bottom, rgba(0,0,0,0.4), rgba(0,0,0,0.7)), url('${quotation.bannerUrl}') center/cover no-repeat` 
            : `linear-gradient(135deg, ${brandColor} 0%, ${brandColor}cc 60%, ${brandColor}99 100%)`
        }}
      >
        <div className="absolute inset-0 opacity-10 [background-image:radial-gradient(circle_at_20%_20%,white_1px,transparent_1px)] [background-size:24px_24px]" />
        <div className="relative max-w-3xl mx-auto flex flex-col items-center mt-4">
          <p className="text-[11px] text-white/80 uppercase tracking-[0.2em] font-semibold mb-3">{settings.companyName || 'Personalized Travel'} presents</p>
          <h1
            className="text-2xl sm:text-4xl font-extrabold text-white leading-tight max-w-xl px-2"
            style={{ textShadow: '0 2px 12px rgba(0,0,0,0.25)' }}
          >
            {quotation.tripName}
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
            {days > 0 && (
              <div className="inline-flex items-center gap-1.5 bg-white text-[13px] font-bold px-4 py-1.5 rounded-full shadow-md text-slate-800">
                <CalendarDays size={14} style={{ color: brandColor }} />
                {days} Day{days !== 1 ? 's' : ''} Itinerary
              </div>
            )}

            {/* Departure Days Badge */}
            {quotation.departureDays?.length === 7 ? (
              <div className="inline-flex items-center gap-1.5 bg-emerald-500 text-white text-[13px] font-bold px-4 py-1.5 rounded-full shadow-md">
                <CheckCircle2 size={14} />
                Daily Departures
              </div>
            ) : quotation.departureDays?.length > 0 ? (
              <div className="inline-flex items-center gap-1.5 bg-white/95 text-slate-800 text-[13px] font-bold px-4 py-1.5 rounded-full shadow-md backdrop-blur-xs">
                <Calendar size={14} className="text-blue-600" />
                Every {quotation.departureDays.join(', ')}
              </div>
            ) : null}

            {/* Tour Type Badges */}
            {quotation.tripTypes?.includes('group') && (
              <div className="inline-flex items-center gap-1.5 bg-white/95 text-slate-800 text-[12px] font-semibold px-3.5 py-1.5 rounded-full shadow-md">
                <Users size={13} className="text-brand-600" /> Group Batch
              </div>
            )}
            {quotation.tripTypes?.includes('customized') && (
              <div className="inline-flex items-center gap-1.5 bg-white/95 text-slate-800 text-[12px] font-semibold px-3.5 py-1.5 rounded-full shadow-md">
                <Sparkles size={13} className="text-violet-600" /> Customized Tour
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 -mt-8 space-y-6 relative">
        {/* Price + Accept Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-lg shadow-slate-900/5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            {quotation.priceQuote > 0 ? (
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Package Price</span>
                <div className="text-3xl font-extrabold mt-0.5" style={{ color: brandColor }}>
                  {formatCurrency(quotation.priceQuote)}
                </div>
                <span className="text-[11px] text-slate-400">per person, all inclusions applied</span>
              </div>
            ) : (
              <div className="text-sm text-slate-500 font-medium">Custom quote — contact us for pricing details.</div>
            )}
          </div>
        </div>

        {/* Departure & Tour Availability Card */}
        {((quotation.departureDays && quotation.departureDays.length > 0) || (quotation.tripTypes && quotation.tripTypes.length > 0)) && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
              {/* Departure Schedule */}
              <div className="p-4 sm:p-5 flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 shrink-0">
                  <CalendarDays size={18} />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Departure Schedule
                  </span>
                  <p className="text-xs font-bold text-slate-800 leading-snug">
                    {quotation.departureDays?.length === 7
                      ? 'Daily Departures Available'
                      : quotation.departureDays?.length > 0
                        ? `Weekly Departures`
                        : 'Flexible / Custom Dates'}
                  </p>
                  {quotation.departureDays?.length === 7 ? (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Every Day (Mon – Sun)
                    </span>
                  ) : quotation.departureDays?.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {quotation.departureDays.map((day) => (
                        <span
                          key={day}
                          className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200"
                        >
                          Every {day}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Tour Format / Batch Availability */}
              <div className="p-4 sm:p-5 flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-violet-50 text-violet-600 shrink-0">
                  <Users size={18} />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Tour Availability
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {quotation.tripTypes?.includes('group') && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-50 text-brand-700 border border-brand-200">
                        <Users size={11} /> Fixed Group Batch
                      </span>
                    )}
                    {quotation.tripTypes?.includes('customized') && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-50 text-violet-700 border border-violet-200">
                        <Sparkles size={11} /> Customized Private
                      </span>
                    )}
                    {(!quotation.tripTypes || quotation.tripTypes.length === 0) && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                        On Request
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    {quotation.tripTypes?.includes('group') && quotation.tripTypes?.includes('customized')
                      ? 'Book seats in a scheduled batch or request a private customized trip.'
                      : quotation.tripTypes?.includes('group')
                        ? 'Join fellow travelers on fixed group departures.'
                        : quotation.tripTypes?.includes('customized')
                          ? '100% private trip tailored to your preferred dates.'
                          : 'Contact us for batch and private tour options.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Trip Highlights */}
        {quotation.highlights?.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
              <Sparkles size={14} className="text-violet-500" /> Trip Highlights
            </h4>
            <div className="flex flex-wrap gap-2">
              {quotation.highlights.map((item, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1.5 bg-violet-50 text-violet-700 text-xs font-medium px-3 py-1.5 rounded-full border border-violet-100"
                >
                  <Sparkles size={11} />
                  {item}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Dynamic Day-by-Day Timeline */}
        {days > 0 && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider pl-1 flex items-center gap-1.5">
              <MapPin size={13} style={{ color: brandColor }} /> Detailed Itinerary Schedule
            </h3>

            <div className="relative pl-5 space-y-3">
              <div className="absolute left-[1.6rem] top-2 bottom-2 w-0.5 border-l-2 border-dashed border-slate-200" />
              {quotation.itineraryDays.map((d) => {
                const isExpanded = expandedDay === d.day;
                return (
                  <div
                    key={d.day}
                    className="relative bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow duration-200"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedDay(isExpanded ? null : d.day)}
                      className="w-full flex justify-between items-center px-5 py-4 text-left font-medium text-slate-800 hover:bg-slate-50/50 transition focus:outline-none"
                    >
                      <div className="flex items-start gap-4">
                        <span
                          className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 mt-0.5 shadow-sm"
                          style={{ backgroundColor: brandColor }}
                        >
                          {d.day}
                        </span>
                        <div>
                          <span className="text-[9px] uppercase font-bold tracking-wider" style={{ color: brandColor }}>Day {d.day}</span>
                          <h4 className="text-sm font-bold text-slate-800 leading-tight mt-0.5">
                            {String(d.title || '').replace(/^day\s*\d+\s*[:\-–.]*\s*/i, '').trim() || `Day ${d.day} Outline`}
                          </h4>
                        </div>
                      </div>
                      <ChevronDown
                        size={18}
                        className={`text-slate-400 transition-transform shrink-0 ${isExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {isExpanded && (
                      <div className="px-5 pb-5 pl-5 sm:pl-[4.25rem] border-t border-slate-100 pt-3 bg-slate-50/30 space-y-2.5">
                        <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                          {d.description || 'Outline details not specified.'}
                        </p>
                        {(String(d.stay || '').trim() || String(d.meals || '').trim()) && (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {String(d.stay || '').trim() && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200/80">
                                <Home size={11} className="text-teal-600 shrink-0" />
                                Stay: {d.stay}
                              </span>
                            )}
                            {String(d.meals || '').trim() && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                                <Utensils size={11} className="text-amber-600 shrink-0" />
                                Meals: {d.meals}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Inclusions / Exclusions */}
        {(quotation.inclusions?.length > 0 || quotation.exclusions?.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {quotation.inclusions?.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                  <ShieldCheck size={14} className="text-emerald-500" /> What's Included
                </h4>
                <ul className="space-y-2">
                  {quotation.inclusions.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-slate-600">
                      <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {quotation.exclusions?.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                  <XCircle size={14} className="text-rose-500" /> What's Not Included
                </h4>
                <ul className="space-y-2">
                  {quotation.exclusions.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-slate-600">
                      <XCircle size={14} className="text-rose-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Pickup Options */}
        {quotation.pickupOptions?.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
              <Navigation size={14} className="text-blue-500" /> Pickup Options
            </h4>
            <ul className="divide-y divide-slate-100">
              {quotation.pickupOptions.map((opt, i) => (
                <li key={i} className="flex items-center justify-between py-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-600 font-medium">
                    <Navigation size={12} className="text-blue-400" /> {opt.location}
                  </span>
                  <span className="font-bold" style={{ color: brandColor }}>{formatCurrency(opt.price)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Trip Photo Gallery (Strictly hidden if not added) */}
        {Array.isArray(quotation.galleryUrls) && quotation.galleryUrls.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
              <Camera size={14} style={{ color: brandColor }} /> Trip Gallery
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {quotation.galleryUrls.map((rawUrl, i) => {
                const src = resolveMediaUrl(rawUrl);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setLightboxUrl(src)}
                    className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer focus:outline-none"
                  >
                    <img
                      src={src}
                      alt={`${quotation.tripName} photo ${i + 1}`}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Sections & Policies */}
        {Array.isArray(quotation.customSections) && quotation.customSections.length > 0 && (
          <div className="space-y-4">
            {quotation.customSections.map((sec, idx) => {
              const title = sec?.title;
              const style = sec?.style || 'list';
              const items = Array.isArray(sec?.items) ? sec.items.filter(Boolean) : [];
              const pairs = Array.isArray(sec?.pairs) ? sec.pairs.filter((p) => p?.label || p?.value) : [];
              const text = sec?.text || '';
              if (!title && items.length === 0 && pairs.length === 0 && !text) return null;

              if (style === 'key_value') {
                return (
                  <div key={sec.id || idx} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    {title && (
                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                        <FileText size={14} style={{ color: brandColor }} />
                        {title}
                      </h4>
                    )}
                    <ul className="divide-y divide-slate-100">
                      {pairs.map((row, i) => (
                        <li key={i} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                          <span className="text-slate-600 font-medium">{row.label || '-'}</span>
                          <span className="font-bold text-slate-900 text-right">{row.value || '-'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              }

              if (style === 'highlight') {
                return (
                  <div
                    key={sec.id || idx}
                    className="bg-amber-50/80 border border-amber-200 border-l-4 border-l-amber-500 rounded-2xl p-5 shadow-sm"
                  >
                    {title && (
                      <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                        <Sparkles size={14} className="text-amber-600" />
                        {title}
                      </h4>
                    )}
                    {items.length > 0 ? (
                      <ul className="space-y-1.5">
                        {items.map((item, i) => (
                          <li key={i} className="flex items-start gap-2 text-xs text-amber-950 font-medium">
                            <span className="text-amber-600 font-bold mt-0.5">•</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-amber-950 whitespace-pre-line leading-relaxed font-medium">{text}</p>
                    )}
                  </div>
                );
              }

              if (style === 'paragraph') {
                return (
                  <div key={sec.id || idx} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    {title && (
                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-2.5">
                        <FileText size={14} style={{ color: brandColor }} />
                        {title}
                      </h4>
                    )}
                    <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">{text}</p>
                  </div>
                );
              }

              const bulletLines = items.length > 0 ? items : text.split('\n').map((l) => l.trim()).filter(Boolean);
              return (
                <div key={sec.id || idx} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  {title && (
                    <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                      <FileText size={14} style={{ color: brandColor }} />
                      {title}
                    </h4>
                  )}
                  <ul className="space-y-2">
                    {bulletLines.map((item, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-slate-600">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: brandColor }} />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}

        {/* Related Quotations */}
        {quotation.relatedQuotations?.length > 0 && (
          <div className="mt-10">
            <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-widest mb-4 flex items-center justify-center gap-2">
              <span className="w-8 h-px bg-slate-200" />
              Other Recommended Trips
              <span className="w-8 h-px bg-slate-200" />
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {quotation.relatedQuotations.map((rq, idx) => (
                <a
                  key={idx}
                  href={`/quote-preview/${rq.id}`}
                  className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm hover:shadow-md hover:border-slate-300 transition group block text-left"
                >
                  <div className="flex justify-between items-start mb-2">
                    <h4 className="text-sm font-bold text-slate-700 group-hover:text-brand-600 transition truncate pr-2" style={{ color: 'inherit' }} onMouseEnter={(e) => e.currentTarget.style.color = brandColor} onMouseLeave={(e) => e.currentTarget.style.color = 'inherit'}>
                      {rq.tripName}
                    </h4>
                    {rq.days > 0 && (
                      <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full shrink-0">
                        {rq.days}D
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-500">
                    {rq.priceQuote > 0 ? formatCurrency(rq.priceQuote) : 'Custom Pricing'}
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

      </main>

      <footer className="max-w-3xl mx-auto text-center text-[10px] text-slate-400 mt-12 px-4 leading-normal">
        <p>{settings.companyName || 'EzzySync Travels'} | Address: {settings.address || '-'}</p>
        {settings.invoiceFooter && <p className="mt-1">{settings.invoiceFooter}</p>}
      </footer>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            aria-label="Close photo"
          >
            <X size={20} />
          </button>
          <img
            src={lightboxUrl}
            alt="Gallery preview"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
