import React, { useEffect, useRef, useState } from 'react';
import AiUsageMeter from '../common/AiUsageMeter.jsx';
import AiCostTag from '../ai/AiCostTag.jsx';
import { usePlanCatalog } from '../../hooks/usePlanCatalog.js';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import Textarea from '../ui/Textarea.jsx';
import Button from '../ui/Button.jsx';
import ImageUploadField from '../ui/ImageUploadField.jsx';
import * as quotationService from '../../services/quotationService';
import * as settingsService from '../../services/settingsService';
import { useToast } from '../../hooks/useToast.jsx';
import * as aiService from '../../services/aiService';
import { uploadFile } from '../../services/uploadService';
import { API_BASE_URL } from '../../services/api';
import { triggerDirectDownload } from '../../utils/fileDownload';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useItineraryDays } from '../../hooks/useItineraryDays.js';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import TagListEditor from './TagListEditor.jsx';
import PickupOptionsEditor from './PickupOptionsEditor.jsx';
import CustomSectionsEditor from './CustomSectionsEditor.jsx';
import PdfReadChoice from './PdfReadChoice.jsx';
import ConfirmDialog from '../common/ConfirmDialog.jsx';
import { PLACEHOLDER_DAY_TITLE, joinDetails, missingAiDetails } from '../../utils/itineraryAiDetails.js';
import {
  MapPin, Plus, Trash, ArrowUp, ArrowDown,
  ClipboardList, Sparkles, Wand2, IndianRupee, CheckCircle2, XCircle,
  Home, Plane, Car, Tag, Calendar, CalendarDays, Users,
  FileText, Upload, ExternalLink, Link2, Download, Camera, Utensils
} from 'lucide-react';

const resolveStoredUrl = (url) => {
  if (!url) return '';
  if (url.includes('/uploads/')) {
    const relativePath = url.substring(url.indexOf('/uploads/'));
    return `${API_BASE_URL.replace('/api', '')}${relativePath}`;
  }
  return url;
};

const tripNameFromFilename = (name) =>
  String(name || '')
    .replace(/\.pdf\b/gi, ' ')
    .replace(/[_-]+/g, ' ')
    // What PDF tools and downloads add to a file name is not part of the trip.
    .replace(/(?:\s*(?:\bcompressed\b|\bcopy\b|\(\d+\)))+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const emptyForm = {
  tripName: '', priceQuote: '',
  itineraryDays: [{ day: 1, title: PLACEHOLDER_DAY_TITLE, description: '', stay: '', meals: '' }],
  inclusions: [], exclusions: [], highlights: [], pickupOptions: [], customSections: [], galleryUrls: [],
  departureDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  tripTypes: ['group', 'customized'],
  hotelCostPerPax: 0, flightCostPerPax: 0, transportCostPerPax: 0, otherCostPerPax: 0, costTemplateId: '',
  brochurePdfUrl: '', brochurePdfName: '', sharePreference: 'crm_link',
};

export default function QuotationFormModal({ open, onClose, onSaved, quotation, allQuotations = [] }) {
  const { user } = useAuth();
  const { isExpired: planExpired, isTrial, limits, usage: planUsage, refresh: refreshPlan } = usePlanStatus();
  const { aiCreditCosts } = usePlanCatalog();
  const isAiLocked = planExpired || limits?.canUseAi === false;
  const isEdit = !!(quotation && quotation.id);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const toast = useToast();

  const [aiDays, setAiDays] = useState(3);
  const [aiRoughIdea, setAiRoughIdea] = useState('');
  const [aiTheme, setAiTheme] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [showAiBuilder, setShowAiBuilder] = useState(false);
  const [showBrochureSection, setShowBrochureSection] = useState(false);
  const [aiGeneratedSuccess, setAiGeneratedSuccess] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [selectedBannerFile, setSelectedBannerFile] = useState(null);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [defaultPolicies, setDefaultPolicies] = useState([]);
  const [uploadingBrochure, setUploadingBrochure] = useState(false);
  const [parsingItineraryPdf, setParsingItineraryPdf] = useState(false);
  const [autoExtractOnUpload, setAutoExtractOnUpload] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [confirmMissing, setConfirmMissing] = useState(null);
  // A new form starts on "daily". Until someone picks the days that is only a
  // default, and must not be told to customers as the PDF's schedule.
  const departureDaysChosen = useRef(false);
  const chooseDepartureDays = (departureDays) => {
    departureDaysChosen.current = true;
    setForm((prev) => ({ ...prev, departureDays }));
  };
  const clearUnchosenDepartureDays = () => {
    if (!isEdit && !departureDaysChosen.current) setForm((prev) => ({ ...prev, departureDays: [] }));
  };

  const brochureLimit = limits?.maxBrochurePdfs;
  const brochureUsed = Number(planUsage?.brochurePdfs ?? 0);
  const alreadyHasSavedPdf = Boolean(isEdit && quotation?.brochurePdfUrl);
  const atBrochureQuota =
    !alreadyHasSavedPdf &&
    !form.brochurePdfUrl &&
    brochureLimit !== undefined &&
    brochureLimit !== -1 &&
    brochureUsed >= brochureLimit;

  /** Merges an AI-produced quotation plan (generated fresh, or extracted
   * from an uploaded PDF) into the form the same way either source: fields
   * that already have real content are left alone, empty ones are filled. */
  const applyQuotationPlan = (plan, { fallbackTripName = '' } = {}) => {
    setForm((prev) => {
      const updated = { ...prev };
      if (!prev.tripName?.trim() || prev.tripName.trim() === aiRoughIdea.trim() || prev.tripName.length < 5) {
        updated.tripName = plan.tripName || prev.tripName || fallbackTripName;
      }
      if ((!prev.priceQuote || Number(prev.priceQuote) === 0) && plan.estimatedPrice) {
        updated.priceQuote = plan.estimatedPrice;
      }
      if (Array.isArray(plan.itineraryDays) && plan.itineraryDays.length > 0) {
        updated.itineraryDays = plan.itineraryDays;
      }
      if (Array.isArray(plan.highlights) && plan.highlights.length > 0) {
        updated.highlights = plan.highlights;
      }
      if (Array.isArray(plan.inclusions) && plan.inclusions.length > 0) {
        updated.inclusions = plan.inclusions;
      }
      if (Array.isArray(plan.exclusions) && plan.exclusions.length > 0) {
        updated.exclusions = plan.exclusions;
      }
      if (Array.isArray(plan.pickupOptions) && plan.pickupOptions.length > 0) {
        updated.pickupOptions = plan.pickupOptions;
      }
      if (Array.isArray(plan.departureDays) && plan.departureDays.length > 0) {
        updated.departureDays = plan.departureDays;
        departureDaysChosen.current = true;
      }
      if (Array.isArray(plan.tripTypes) && plan.tripTypes.length > 0) {
        updated.tripTypes = plan.tripTypes;
      }
      return updated;
    });
  };

  const handleItineraryPdfUpload = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast.error('Please upload a PDF file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size too large. Maximum allowed size is 10MB.');
      return;
    }
    if (atBrochureQuota) {
      toast.error(
        brochureLimit === 0
          ? 'Your current plan does not allow uploading brochure PDFs.'
          : `Brochure PDF limit reached (${brochureUsed}/${brochureLimit} used). Upgrade or remove an existing PDF.`
      );
      return;
    }

    setUploadingBrochure(true);
    let uploadedUrl = '';
    try {
      uploadedUrl = await uploadFile(file);
    } catch (uploadErr) {
      toast.error(uploadErr.response?.data?.message || 'Failed to upload brochure PDF.');
      setUploadingBrochure(false);
      return;
    }
    setUploadingBrochure(false);

    setForm((prev) => {
      const next = {
        ...prev,
        brochurePdfUrl: uploadedUrl,
        brochurePdfName: file.name,
        sharePreference: 'uploaded_pdf',
      };
      if (!prev.tripName?.trim()) {
        const suggested = tripNameFromFilename(file.name);
        if (suggested) next.tripName = suggested;
      }
      return next;
    });

    if (isAiLocked || !autoExtractOnUpload) {
      clearUnchosenDepartureDays();
      toast.success('PDF attached. Fill the details below so AI can answer customers about this trip.');
      return;
    }

    setParsingItineraryPdf(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const plan = await aiService.parseItineraryPdf(formData);
      if (plan) {
        applyQuotationPlan(plan, { fallbackTripName: tripNameFromFilename(file.name) });
        setAiGeneratedSuccess(true);
        toast.success(`PDF attached & ${plan.itineraryDays?.length || 0} days extracted with AI!`);
      } else {
        clearUnchosenDepartureDays();
        toast.success(`Brochure PDF "${file.name}" attached. Fill price & basic details below.`);
      }
    } catch (err) {
      clearUnchosenDepartureDays();
      toast.warning(err.response?.data?.message || `PDF attached, but AI extraction failed — you can fill fields manually.`);
    } finally {
      setParsingItineraryPdf(false);
      refreshPlan();
    }
  };

  const handleSyncSavedPdfAi = async () => {
    if (!quotation?.quotationId || isAiLocked) return;
    setParsingItineraryPdf(true);
    try {
      const plan = await quotationService.syncPdfToAi(quotation.quotationId);
      if (!plan) {
        toast.error('Could not extract itinerary details from the saved PDF.');
        return;
      }
      applyQuotationPlan(plan, { fallbackTripName: tripNameFromFilename(form.brochurePdfName) });
      setAiGeneratedSuccess(true);
      toast.success(`✨ ${plan.itineraryDays?.length || 0} days synced from saved PDF!`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to extract details from the saved PDF.');
    } finally {
      setParsingItineraryPdf(false);
      refreshPlan();
    }
  };

  const handleRemoveBrochurePdf = () => {
    setForm((prev) => ({
      ...prev,
      brochurePdfUrl: '',
      brochurePdfName: '',
      sharePreference: prev.sharePreference === 'uploaded_pdf' ? 'crm_link' : prev.sharePreference,
    }));
  };

  const handleAiItineraryGenerate = async () => {
    const rawTrip = (aiRoughIdea || form.tripName || '').trim();
    if (!rawTrip) {
      toast.error('Please enter a destination or rough trip concept in the AI planner.');
      return;
    }
    if (Number(aiDays) < 1 || Number(aiDays) > 15) {
      toast.error('Please enter a valid number of days (1 to 15).');
      return;
    }
    setAiLoading(true);
    setAiGeneratedSuccess(false);
    try {
      const notesCombined = [
        aiRoughIdea.trim() ? `Trip Concept & Pickups: ${aiRoughIdea.trim()}` : '',
        aiTheme.trim() ? `Preferences & Inclusions: ${aiTheme.trim()}` : '',
      ].filter(Boolean).join(' | ');

      const response = await aiService.generateItinerary({
        tripName: rawTrip,
        days: Number(aiDays),
        notes: notesCombined || rawTrip,
        format: 'full_quotation',
        fullQuotation: true,
      });

      const plan = response?.quotationPlan;
      if (plan) {
        applyQuotationPlan(plan, { fallbackTripName: rawTrip });
        setAiGeneratedSuccess(true);
        toast.success(
          `✨ Complete Quotation Generated! ${plan.itineraryDays?.length || 0} Days, ${plan.highlights?.length || 0} Highlights, Inclusions & Pickups populated.`
        );
      } else if (response?.itinerary && Array.isArray(response.itinerary)) {
        setForm((prev) => ({
          ...prev,
          itineraryDays: response.itinerary,
        }));
        setAiGeneratedSuccess(true);
        toast.success(`✨ Generated a ${aiDays}-day itinerary schedule!`);
      } else {
        toast.error('AI generated invalid structured data format.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate itinerary with AI.');
    } finally {
      setAiLoading(false);
      refreshPlan();
    }
  };

  const [templates, setTemplates] = useState([]);
  const [showCosting, setShowCosting] = useState(false);

  useEffect(() => {
    if (open && user?.role === 'ADMIN') {
      import('../../services/expenseService').then((expenseService) => {
        expenseService.listTemplates().then((data) => {
          setTemplates(data || []);
        }).catch(() => { });
      });
    }
  }, [open, user]);

  const handleCostTemplateChange = (e) => {
    const templateId = e.target.value;
    if (!templateId) {
      setForm((prev) => ({
        ...prev,
        costTemplateId: '',
      }));
      return;
    }
    const t = templates.find((x) => x.id === templateId);
    if (t) {
      setForm((prev) => ({
        ...prev,
        costTemplateId: templateId,
        hotelCostPerPax: Number(t.hotel_cost_per_pax || 0),
        flightCostPerPax: Number(t.flight_cost_per_pax || 0),
        transportCostPerPax: Number(t.transport_cost_per_pax || 0),
        otherCostPerPax: Number(t.other_cost_per_pax || 0),
      }));
      toast.success(`Costing template "${t.template_name}" rates pre-filled!`);
    }
  };

  useEffect(() => {
    if (open) {
      setForm(quotation ? {
        ...emptyForm,
        ...quotation,
        brochurePdfUrl: quotation.brochurePdfUrl || '',
        brochurePdfName: quotation.brochurePdfName || '',
        sharePreference: quotation.sharePreference || (quotation.brochurePdfUrl ? 'uploaded_pdf' : 'crm_link'),
        customSections: Array.isArray(quotation.customSections) ? quotation.customSections : [],
        galleryUrls: Array.isArray(quotation.galleryUrls) ? quotation.galleryUrls : [],
        departureDays: Array.isArray(quotation.departureDays || quotation.departure_days) && (quotation.departureDays || quotation.departure_days).length > 0
          ? (quotation.departureDays || quotation.departure_days)
          // Left empty on purpose for a PDF; opening the form must not make it "daily".
          : quotation.brochurePdfUrl ? [] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        tripTypes: Array.isArray(quotation.tripTypes || quotation.trip_types) && (quotation.tripTypes || quotation.trip_types).length > 0
          ? (quotation.tripTypes || quotation.trip_types)
          : ['group', 'customized'],
      } : emptyForm);
      setErrors({});
      setConfirmMissing(null);
      departureDaysChosen.current = false;
      setShowAiBuilder(false);
      setShowBrochureSection(false);
      setAiGeneratedSuccess(false);
      setAutoExtractOnUpload(!isAiLocked);
      setAiRoughIdea(quotation?.tripName || '');
      setAiTheme('');
      setAiDays(quotation?.itineraryDays?.length || 3);
      setSelectedBannerFile(null);
      
      // Auto-expand costing if existing quotation has saved cost values
      if (quotation && (Number(quotation.hotelCostPerPax) > 0 || Number(quotation.flightCostPerPax) > 0 || Number(quotation.transportCostPerPax) > 0 || Number(quotation.otherCostPerPax) > 0)) {
        setShowCosting(true);
      } else {
        setShowCosting(false);
      }

      // Load saved agency default policies template & optionally auto-attach on new itinerary
      settingsService.getSettings()
        .then((s) => {
          const savedPolicies = Array.isArray(s?.defaultItineraryPolicies) ? s.defaultItineraryPolicies : [];
          setDefaultPolicies(savedPolicies);
          if (!quotation && s?.autoAttachDefaultPolicies && savedPolicies.length > 0) {
            const cloned = savedPolicies.map((sec, idx) => ({
              ...sec,
              id: `sec-${Date.now()}-${idx}`,
              items: Array.isArray(sec.items) ? [...sec.items] : [],
              pairs: Array.isArray(sec.pairs) ? sec.pairs.map((p) => ({ ...p })) : [],
            }));
            setForm((prev) => (prev.customSections?.length > 0 ? prev : { ...prev, customSections: cloned }));
          }
        })
        .catch(() => {});
    }
  }, [open, quotation]);

  const handleLoadDefaultPolicies = () => {
    if (!defaultPolicies.length) return;
    const existingTitles = new Set(
      (form.customSections || []).map((s) => String(s?.title || '').trim().toLowerCase()).filter(Boolean)
    );
    const additions = defaultPolicies
      .filter((sec) => !existingTitles.has(String(sec?.title || '').trim().toLowerCase()))
      .map((sec, idx) => ({
        ...sec,
        id: `sec-${Date.now()}-${idx}`,
        items: Array.isArray(sec.items) ? [...sec.items] : [],
        pairs: Array.isArray(sec.pairs) ? sec.pairs.map((p) => ({ ...p })) : [],
      }));

    if (additions.length === 0) {
      toast.info('Agency default policies are already added.');
      return;
    }
    setForm((prev) => ({ ...prev, customSections: [...(prev.customSections || []), ...additions] }));
    toast.success(`Loaded ${additions.length} default ${additions.length === 1 ? 'policy' : 'policies'}!`);
  };

  const handleGalleryUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    const current = Array.isArray(form.galleryUrls) ? form.galleryUrls : [];
    const remaining = 6 - current.length;
    if (remaining <= 0) {
      toast.error('Maximum 6 gallery photos allowed per itinerary.');
      return;
    }
    const batch = files.slice(0, remaining);
    if (files.length > remaining) {
      toast.info(`Only ${remaining} more ${remaining === 1 ? 'photo' : 'photos'} can be added (max 6).`);
    }

    setUploadingGallery(true);
    const uploadedUrls = [];
    for (const file of batch) {
      if (!file.type.startsWith('image/')) {
        toast.error(`Skipped "${file.name}" — only image files allowed.`);
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error(`Skipped "${file.name}" — max image size is 5MB.`);
        continue;
      }
      try {
        const url = await uploadFile(file);
        if (url) uploadedUrls.push(url);
      } catch (err) {
        toast.error(err.response?.data?.message || `Failed to upload "${file.name}".`);
      }
    }
    setUploadingGallery(false);

    if (uploadedUrls.length > 0) {
      setForm((prev) => ({
        ...prev,
        galleryUrls: [...(prev.galleryUrls || []), ...uploadedUrls].slice(0, 6),
      }));
      toast.success(`Added ${uploadedUrls.length} gallery ${uploadedUrls.length === 1 ? 'photo' : 'photos'}.`);
    }
  };

  const set = (key) => (e) => {
    setForm({ ...form, [key]: e.target.value });
    if (errors[key]) setErrors({ ...errors, [key]: '' });
  };

  const { handleDayChange, addDay, removeDay, moveDay } = useItineraryDays(form, setForm, toast);

  const validate = () => {
    const e = {};
    if (!form.tripName) e.tripName = 'Trip / Package name is required.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    const missing = form.brochurePdfUrl ? missingAiDetails(form) : [];
    if (missing.length) setConfirmMissing(missing);
    else save();
  };

  const save = async () => {
    setConfirmMissing(null);

    const hasUploadedPdf = Boolean(String(form.brochurePdfUrl || '').trim());
    let finalDays = (form.itineraryDays || []).filter((d) => String(d?.title || '').trim() || String(d?.description || '').trim());

    if (
      hasUploadedPdf &&
      form.sharePreference === 'uploaded_pdf' &&
      finalDays.length === 1 &&
      finalDays[0].title === PLACEHOLDER_DAY_TITLE &&
      !String(finalDays[0].description || '').trim()
    ) {
      finalDays = [];
    }

    if (!hasUploadedPdf) {
      const emptyDay = (form.itineraryDays || []).find((d) => !String(d?.title || '').trim());
      if (emptyDay) {
        toast.error(`Please provide a title for Day ${emptyDay.day} in the itinerary.`);
        return;
      }
    }

    setSaving(true);
    try {
      let finalBannerUrl = form.bannerUrl;

      if (selectedBannerFile) {
        setUploadingBanner(true);
        try {
          finalBannerUrl = await uploadFile(selectedBannerFile);
          setSelectedBannerFile(null);
        } catch (uploadErr) {
          toast.error(uploadErr.response?.data?.message || 'Failed to upload banner.');
          setSaving(false);
          setUploadingBanner(false);
          return;
        }
        setUploadingBanner(false);
      }

      const payload = {
        ...form,
        itineraryDays: finalDays,
        bannerUrl: finalBannerUrl,
        priceQuote: Number(form.priceQuote || 0),
        sharePreference: form.sharePreference || (hasUploadedPdf ? 'uploaded_pdf' : 'crm_link'),
      };
      if (isEdit) {
        await quotationService.updateQuotation(quotation.quotationId, payload);
        toast.success('Itinerary updated successfully.');
      } else {
        await quotationService.createQuotation(payload);
        toast.success('Itinerary created successfully.');
      }
      refreshPlan();
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save itinerary.');
    } finally {
      setSaving(false);
    }
  };

  const brochureBusy = uploadingBrochure || parsingItineraryPdf;
  const hasBrochure = Boolean(form.brochurePdfUrl);
  const aiCannotAnswer = missingAiDetails(form);
  const canSyncSavedPdf = Boolean(
    !isAiLocked && isEdit && hasBrochure && form.brochurePdfUrl === quotation?.brochurePdfUrl
  );

  const shareModeLabel =
    form.sharePreference === 'uploaded_pdf' && hasBrochure
      ? 'Own PDF'
      : form.sharePreference === 'crm_pdf'
        ? 'CRM PDF'
        : 'CRM Link';

  return (
    <Drawer open={open} onClose={onClose} title={isEdit ? 'Edit Itinerary' : 'Create Itinerary'}>
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Brochure PDF + WhatsApp Share Preference - collapsed until opened (works on ALL plans) */}
        <div className={`rounded-2xl border transition ${showBrochureSection ? 'border-teal-200 bg-teal-50/30 p-4 space-y-3.5' : 'border-slate-200 bg-white px-4 py-3'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 rounded-lg bg-teal-50 text-teal-700 shrink-0">
                <FileText size={16} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 truncate">
                  Brochure PDF & Share <span className="font-normal text-slate-400">(optional)</span>
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {hasBrochure
                    ? `PDF attached · WhatsApp mode: ${shareModeLabel}`
                    : `WhatsApp mode: ${shareModeLabel}${brochureLimit !== undefined ? ` · ${brochureUsed}/${brochureLimit === -1 ? '∞' : brochureLimit} PDFs` : ''}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowBrochureSection(!showBrochureSection)}
              aria-expanded={showBrochureSection}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                showBrochureSection
                  ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  : 'bg-teal-600 hover:bg-teal-700 text-white'
              }`}
            >
              {showBrochureSection ? 'Close' : hasBrochure ? 'Manage PDF' : 'Upload PDF'}
            </button>
          </div>

          {showBrochureSection && (
            <div className="space-y-3.5 pt-3.5 border-t border-teal-200/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  Upload your own PDF (max 10MB) — works with or without an AI plan.
                </p>
                {brochureLimit !== undefined && (
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                      atBrochureQuota
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {brochureUsed} / {brochureLimit === -1 ? '∞' : brochureLimit} PDFs
                  </span>
                )}
              </div>

              {!atBrochureQuota && (
                <PdfReadChoice
                  readWithAi={!isAiLocked && autoExtractOnUpload}
                  onChange={setAutoExtractOnUpload}
                  aiLocked={isAiLocked}
                  disabled={brochureBusy}
                />
              )}

              {hasBrochure ? (
                <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-white border border-teal-200">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText size={18} className="text-teal-700 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate" title={form.brochurePdfName || 'Uploaded Brochure PDF'}>
                        {form.brochurePdfName || 'Itinerary Brochure.pdf'}
                      </p>
                      <p className="text-[10px] text-teal-700 font-medium">
                        Attached & ready for WhatsApp sharing
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <a
                      href={resolveStoredUrl(form.brochurePdfUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition"
                    >
                      <ExternalLink size={12} /> View
                    </a>
                    {canSyncSavedPdf && (
                      <button
                        type="button"
                        disabled={brochureBusy}
                        onClick={handleSyncSavedPdfAi}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                        title="Extract trip name, price & day-by-day details from this saved PDF"
                      >
                        <Sparkles size={12} className={parsingItineraryPdf ? 'animate-spin' : ''} />
                        {parsingItineraryPdf ? 'Syncing…' : <>Sync AI Details <AiCostTag feature="pdf_extract" /></>}
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer">
                      <Upload size={12} /> Replace
                      <input type="file" accept="application/pdf" className="hidden" disabled={brochureBusy} onChange={handleItineraryPdfUpload} />
                    </label>
                    <button
                      type="button"
                      disabled={brochureBusy}
                      onClick={handleRemoveBrochurePdf}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    >
                      <Trash size={12} /> Remove
                    </button>
                  </div>
                </div>
              ) : atBrochureQuota ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-2">
                  <span>
                    {brochureLimit === 0
                      ? 'Your current plan does not allow PDF uploads. Upgrade to unlock brochure uploads, or use CRM PDF / Link below.'
                      : `You have reached your plan limit (${brochureUsed}/${brochureLimit} uploaded PDFs). Remove an older PDF or upgrade to upload more.`}
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  <label
                    className={`flex items-center justify-center gap-2 border-2 border-dashed rounded-xl p-3 bg-white cursor-pointer transition ${
                      brochureBusy
                        ? 'border-teal-300 bg-teal-50/60'
                        : 'border-slate-200 hover:border-teal-400 hover:bg-teal-50/30'
                    }`}
                  >
                    <Upload size={15} className="text-teal-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-700">
                      {uploadingBrochure
                        ? 'Uploading Brochure PDF…'
                        : parsingItineraryPdf
                          ? 'Extracting details with AI…'
                          : 'Upload Itinerary PDF (max 10MB)'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      disabled={brochureBusy}
                      onChange={handleItineraryPdfUpload}
                    />
                  </label>
                </div>
              )}

              {hasBrochure && !brochureBusy && aiCannotAnswer.length > 0 && (
                <p role="status" className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                  AI cannot answer customers about <strong>{joinDetails(aiCannotAnswer)}</strong> yet. It reads only what is filled below, not the PDF.
                </p>
              )}

              {/* Share Preference Selector */}
              <div className="pt-2 border-t border-teal-200/50 space-y-1.5">
                <span className="text-[11px] font-bold text-slate-700 block">When your team shares on WhatsApp:</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      key: 'uploaded_pdf',
                      label: 'Own PDF',
                      icon: FileText,
                      disabled: !hasBrochure,
                    },
                    {
                      key: 'crm_pdf',
                      label: 'CRM PDF',
                      icon: ClipboardList,
                      disabled: false,
                    },
                    {
                      key: 'crm_link',
                      label: 'CRM Link',
                      icon: Link2,
                      disabled: false,
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = form.sharePreference === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => setForm((prev) => ({ ...prev, sharePreference: opt.key }))}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition ${
                          opt.disabled
                            ? 'opacity-45 cursor-not-allowed bg-slate-50 border-slate-200 text-slate-400'
                            : active
                              ? 'bg-teal-600 border-teal-600 text-white shadow-xs cursor-pointer'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <Icon size={13} className="shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500">
                  {form.sharePreference === 'uploaded_pdf'
                    ? 'Sends your uploaded PDF brochure on WhatsApp. Fill Price & Highlights below so AI/team can quote pricing accurately.'
                    : form.sharePreference === 'crm_pdf'
                      ? 'Generates a branded PDF directly from the Day-by-Day details below and sends it on WhatsApp.'
                      : 'Your team sends a web preview link with pickup quote calculator. AI always sends the PDF file, so customers can open it on any phone.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* AI planner - optional, closed until the agent asks for it. Each
            generation spends AI credits (plan credits first, then the AI Wallet). */}
        <div className={`rounded-2xl border transition ${showAiBuilder ? 'border-violet-200 bg-violet-50/50 p-4' : 'border-slate-200 bg-white px-4 py-3'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 rounded-lg bg-violet-100 text-violet-700 shrink-0">
                <Wand2 size={15} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">Fill with AI <span className="font-normal text-slate-400">(optional)</span></p>
                <p className="text-[11px] text-slate-500 truncate">Describe the trip and AI drafts the days, inclusions and pickups for you.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAiBuilder(!showAiBuilder)}
              aria-expanded={showAiBuilder}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${showAiBuilder ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50' : 'bg-violet-600 hover:bg-violet-700 text-white'}`}
            >
              {showAiBuilder ? 'Close' : 'Use AI'}
            </button>
          </div>

          {showAiBuilder && (
            <p className="mt-2 text-[11px] text-slate-600">
              Prefer to write it yourself? Fill the form below for 0 credits. AI answers customers the same way in both cases.
            </p>
          )}

          {showAiBuilder && (
            isAiLocked ? (
              <div className="pt-3 mt-3 border-t border-violet-100/60 text-center py-4 space-y-2">
                <p className="text-xs text-slate-500 font-semibold">AI is not included in your current plan</p>
                <p className="text-[10px] text-slate-400">Choose a plan from Profile to use AI drafting.</p>
              </div>
            ) : (
              <div className="space-y-3.5 pt-3.5 mt-3.5 border-t border-violet-200/60 text-xs">
                {/* Destination & Rough Idea */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Destination / Rough Trip Concept & Pickups <span className="text-rose-500">*</span>
                  </label>
                  <Textarea
                    rows={2}
                    placeholder="e.g. 3D/2N Chopta Tungnath Trek from Delhi 4500 & Rishikesh 3500 via Devprayag, Rudraprayag with camping & meals"
                    value={aiRoughIdea}
                    onChange={(e) => setAiRoughIdea(e.target.value)}
                    className="w-full text-xs"
                    inputClassName="bg-white focus:ring-violet-400/20 focus:border-violet-400 border-violet-200 text-xs placeholder:text-slate-400 rounded-xl"
                  />
                  <p className="text-[10px] text-violet-700 mt-1 flex items-center gap-1 font-medium">
                    <span>💡</span> Mention pickup cities and prices (e.g. "Delhi 4500, Rishikesh 3500") and AI will automatically prefill pickup options with those rates!
                  </p>
                </div>

                {/* Days & Preferences */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <Input
                    className="sm:col-span-1"
                    label="Number of Days"
                    type="number"
                    min={1}
                    max={15}
                    value={aiDays}
                    onChange={(e) => setAiDays(Math.max(1, Math.min(15, Number(e.target.value))))}
                    inputClassName="bg-white focus:ring-violet-400/20 focus:border-violet-400 border-violet-200 text-xs rounded-xl"
                  />
                  <Input
                    className="sm:col-span-3"
                    label="Travel Style & Preferences (Optional)"
                    type="text"
                    placeholder="e.g. Luxury alpine tents, bonfire & music, vegetarian meals, sunset photography..."
                    value={aiTheme}
                    onChange={(e) => setAiTheme(e.target.value)}
                    inputClassName="bg-white focus:ring-violet-400/20 focus:border-violet-400 border-violet-200 text-xs placeholder:text-slate-400 rounded-xl"
                  />
                </div>

                {/* Quick Suggestion Chips */}
                <div className="space-y-1.5 pt-0.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Quick Suggestions:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '🏔️ Chopta Tungnath (3D)', prompt: 'Chopta Tungnath & Chandrashila Peak Trek with Delhi 4500 & Rishikesh 3500 pickup, visiting Devprayag Sangam & Rudraprayag', days: 3 },
                      { label: '🌊 Kerala Backwaters (5D)', prompt: '5N/6D Kerala Backwaters & Munnar Tea Gardens with luxury houseboat and Cochin pickup 18000', days: 5 },
                      { label: '❄️ Manali & Kasol (4D)', prompt: '4D/3N Manali, Solang Valley, Atal Tunnel & Kasol with Delhi pickup 6500 and Chandigarh pickup 5500', days: 4 },
                      { label: '🛕 Kedarnath Yatra (5D)', prompt: '5D/4N Kedarnath Yatra with Guptkashi, Devprayag, Rudraprayag and Haridwar pickup 9500', days: 5 },
                      { label: '🏜️ Jaisalmer Desert (3D)', prompt: '3D/2N Jaisalmer Desert Safari, Sam Sand Dunes camp, Fort visit with Jodhpur pickup 5500', days: 3 },
                      { label: '🏖️ Goa Beach Holiday (4D)', prompt: '4D/3N Goa Holiday covering North & South Goa, Calangute, Dudhsagar and Goa airport pickup 8500', days: 4 },
                    ].map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setAiRoughIdea(item.prompt);
                          setAiDays(item.days);
                        }}
                        className="px-2.5 py-1 bg-white hover:bg-violet-100/70 border border-violet-200 rounded-lg text-[10px] font-semibold text-violet-800 transition shadow-2xs cursor-pointer active:scale-95"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2.5 border-t border-violet-200/60">
                  <div className="text-[11px] text-slate-500">
                    {aiLoading ? (
                      <span className="text-violet-700 font-semibold flex items-center gap-1.5 animate-pulse">
                        <Sparkles size={14} className="text-violet-600 animate-spin" />
                        AI is compiling days, attraction spots, inclusions, exclusions & pickup rates...
                      </span>
                    ) : aiGeneratedSuccess ? (
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <CheckCircle2 size={14} className="text-emerald-600" />
                        Complete package generated! All fields below have been auto-filled.
                      </span>
                    ) : (
                      <AiUsageMeter compact cost={aiCreditCosts.itinerary_generate || 1} limits={limits} usage={planUsage} />
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={handleAiItineraryGenerate}
                    className="px-5 h-10 bg-gradient-to-r from-violet-600 to-indigo-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-md transition disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Sparkles size={14} className={aiLoading ? 'animate-spin' : ''} />
                    {aiLoading ? 'Drafting…' : <>Generate with AI <AiCostTag feature="itinerary_generate" /></>}
                  </button>
                </div>
              </div>
            )
          )}
        </div>

        {/* Trip Name + Price Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            className="sm:col-span-2"
            label="Trip / Itinerary Name"
            icon={MapPin}
            required
            error={errors.tripName}
            hint="This name appears on the client preview link"
            placeholder="e.g. 5N/6D Kerala Backwaters Luxury Tour"
            value={form.tripName}
            onChange={set('tripName')}
          />
          <Input
            label="Package Price (₹)"
            icon={IndianRupee}
            type="number"
            min={0}
            placeholder="e.g. 45000"
            hint="Total price shown on itinerary preview"
            value={form.priceQuote}
            onChange={set('priceQuote')}
          />
        </div>

        {/* Itinerary Builder Header */}
        <div className="flex justify-between items-center bg-slate-50 p-4 rounded-2xl border border-slate-100 shadow-sm">
          <div>
            <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <ClipboardList size={15} className="text-brand-500" />
              <span>Day-by-Day Itinerary Timeline ({form.itineraryDays.length} {form.itineraryDays.length === 1 ? 'Day' : 'Days'})</span>
            </h4>
            <p className="text-[10px] text-slate-400 mt-0.5">Rearrange, add or delete tour schedule nodes instantly</p>
          </div>
          <Button type="button" onClick={addDay} className="text-xs gap-1.5 px-4">
            <Plus size={14} /> Add Day
          </Button>
        </div>

        {/* Days Timeline Loop */}
        <div className="relative pl-10 space-y-6 max-h-[380px] overflow-y-auto pr-2 py-2">
          {/* Vertical Timeline Path Line */}
          <div className="absolute left-[1.5rem] top-4 bottom-8 w-0.5 border-l-2 border-dashed border-slate-200" />

          {form.itineraryDays.map((d, index) => (
            <div key={index} className="relative bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition duration-200 space-y-4">
              {/* Circle Node on timeline */}
              <div className="absolute -left-[1.625rem] top-[1.375rem] w-6 h-6 rounded-full bg-brand-50 border-2 border-brand-500 flex items-center justify-center shadow-sm">
                <span className="text-[10px] font-extrabold text-brand-600">{d.day}</span>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="bg-brand-50 text-brand-700 px-3 py-1 rounded-lg text-xs font-extrabold tracking-wide uppercase">
                    Day {d.day} Plan
                  </span>
                </div>
                
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveDay(index, -1)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 disabled:opacity-30 disabled:hover:bg-transparent transition"
                    title="Move Day Up"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={index === form.itineraryDays.length - 1}
                    onClick={() => moveDay(index, 1)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 disabled:opacity-30 disabled:hover:bg-transparent transition"
                    title="Move Day Down"
                  >
                    <ArrowDown size={15} />
                  </button>
                  {form.itineraryDays.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeDay(index)}
                      className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 transition ml-1"
                      title="Delete Day"
                    >
                      <Trash size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <Input
                  label="Day Title / Milestone"
                  placeholder={`e.g. Day ${d.day} - Arrival at Airport, Transfer to Hotel & Welcome Dinner`}
                  value={d.title}
                  onChange={(e) => handleDayChange(index, 'title', e.target.value)}
                />

                <Textarea
                  label="Schedule Details & Inclusions"
                  rows={2}
                  placeholder="Describe hotel check-ins, attractions visited, tour guides, transport type, and meals included (B/L/D)..."
                  value={d.description}
                  onChange={(e) => handleDayChange(index, 'description', e.target.value)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <Input
                    label="Stay / Hotel (Optional)"
                    icon={Home}
                    placeholder="e.g. Swiss Alpine Camp / 3★ Hotel"
                    value={d.stay || ''}
                    onChange={(e) => handleDayChange(index, 'stay', e.target.value)}
                  />
                  <Input
                    label="Meals (Optional)"
                    icon={Utensils}
                    placeholder="e.g. Breakfast & Dinner (MAP)"
                    value={d.meals || ''}
                    onChange={(e) => handleDayChange(index, 'meals', e.target.value)}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Inclusions / Exclusions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
          <TagListEditor
            label="Inclusions"
            icon={CheckCircle2}
            tone="text-emerald-500"
            items={form.inclusions}
            onChange={(items) => setForm({ ...form, inclusions: items })}
            placeholder="e.g. Airport pickup & drop"
          />
          <TagListEditor
            label="Exclusions"
            icon={XCircle}
            tone="text-rose-500"
            items={form.exclusions}
            onChange={(items) => setForm({ ...form, exclusions: items })}
            placeholder="e.g. Airfare / train tickets"
          />
        </div>

        {/* Highlights (Optional) */}
        <div className="pt-2 border-t border-slate-200">
          <TagListEditor
            label="Trip Highlights (Optional)"
            icon={Sparkles}
            tone="text-violet-500"
            items={form.highlights}
            onChange={(items) => setForm({ ...form, highlights: items })}
            placeholder="e.g. Sunset houseboat cruise"
          />
        </div>

        {/* Pickup Options (Optional) */}
        <div className="pt-2 border-t border-slate-200">
          <PickupOptionsEditor
            items={form.pickupOptions}
            onChange={(items) => setForm({ ...form, pickupOptions: items })}
          />
        </div>

        {/* Custom Sections & Policies (Cancellation Policy, Notes, Highlights) */}
        <CustomSectionsEditor
          sections={form.customSections || []}
          onChange={(sections) => setForm({ ...form, customSections: sections })}
          defaultPolicies={defaultPolicies}
          onLoadDefaultPolicies={handleLoadDefaultPolicies}
        />

        {/* Departure Days & Tour Availability */}
        <div className="pt-2 border-t border-slate-200">
          <div className="bg-slate-50/90 border border-slate-200/90 rounded-2xl p-4 space-y-3 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 pb-2.5">
              <div>
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                  <Calendar size={14} className="text-brand-600" />
                  <span>Tour Availability & Departure Schedule</span>
                </h4>
              </div>

              {/* Quick Status Pill */}
              <div className="flex items-center gap-1">
                {form.departureDays?.length === 7 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <CheckCircle2 size={11} className="text-emerald-600" /> Daily Departure
                  </span>
                ) : form.departureDays?.length > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    <Calendar size={11} className="text-blue-600" /> Every {form.departureDays.join(', ')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800 border border-amber-200">
                    Custom / On Request Dates
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Tour Type / Format Checkboxes */}
              <div className="space-y-2">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1">
                  <Users size={13} className="text-slate-500" />
                  <span>Tour Type Availability:</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const exists = form.tripTypes?.includes('group');
                      const updated = exists
                        ? form.tripTypes.filter((t) => t !== 'group')
                        : [...(form.tripTypes || []), 'group'];
                      setForm({ ...form, tripTypes: updated });
                    }}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                      form.tripTypes?.includes('group')
                        ? 'bg-brand-50/90 border-brand-500 text-brand-800 ring-1 ring-brand-500/30 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Users size={14} className={form.tripTypes?.includes('group') ? 'text-brand-600' : 'text-slate-400'} />
                      <span>Fixed Batch / Group</span>
                    </span>
                    <input
                      type="checkbox"
                      readOnly
                      checked={form.tripTypes?.includes('group') || false}
                      className="checkbox checkbox-xs checkbox-primary pointer-events-none"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const exists = form.tripTypes?.includes('customized');
                      const updated = exists
                        ? form.tripTypes.filter((t) => t !== 'customized')
                        : [...(form.tripTypes || []), 'customized'];
                      setForm({ ...form, tripTypes: updated });
                    }}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                      form.tripTypes?.includes('customized')
                        ? 'bg-violet-50/90 border-violet-500 text-violet-800 ring-1 ring-violet-500/30 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Sparkles size={14} className={form.tripTypes?.includes('customized') ? 'text-violet-600' : 'text-slate-400'} />
                      <span>Customized / Private</span>
                    </span>
                    <input
                      type="checkbox"
                      readOnly
                      checked={form.tripTypes?.includes('customized') || false}
                      className="checkbox checkbox-xs checkbox-secondary pointer-events-none"
                    />
                  </button>
                </div>
                <p className="text-[10px] text-slate-400">Select both if your agency offers both group batch and private options.</p>
              </div>

              {/* Departure Days Pills */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1">
                    <CalendarDays size={13} className="text-slate-500" />
                    <span>Departure Days:</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => chooseDepartureDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])}
                      className="text-[10px] font-bold text-brand-600 hover:underline px-1.5 py-0.5 rounded cursor-pointer"
                    >
                      Daily (All 7)
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => chooseDepartureDays(['Fri', 'Sat'])}
                      className="text-[10px] font-bold text-slate-600 hover:underline px-1.5 py-0.5 rounded cursor-pointer"
                    >
                      Weekends (Fri-Sat)
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => chooseDepartureDays([])}
                      className="text-[10px] font-medium text-slate-400 hover:text-rose-600 px-1 py-0.5 rounded cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* 7 Days of the week */}
                <div className="grid grid-cols-7 gap-1.5">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
                    const isSelected = form.departureDays?.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          const days = form.departureDays || [];
                          const updated = days.includes(day)
                            ? days.filter((d) => d !== day)
                            : [...days, day];
                          chooseDepartureDays(updated);
                        }}
                        className={`h-9 rounded-xl text-xs font-bold transition flex items-center justify-center cursor-pointer border ${
                          isSelected
                            ? 'bg-brand-600 text-white border-brand-600 shadow-xs scale-102'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                        }`}
                        title={day}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-400">
                  {form.departureDays?.length === 7
                    ? 'All 7 days selected: Means Daily Departure (Departs all 7 days of the week).'
                    : form.departureDays?.length > 0
                    ? `Selected departures: Every ${form.departureDays.join(', ')}`
                    : 'No days selected: Departure on custom request.'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Advanced Settings: Banner & Related Trips */}
        <div className="pt-4 border-t border-slate-200 space-y-4">
          <ImageUploadField
            key={quotation?.id || quotation?.quotation_id || 'new'}
            label="Banner Image (Optional)"
            hint="This image will be used as the background banner for the public itinerary link."
            value={form.bannerUrl}
            uploading={uploadingBanner}
            size="banner"
            imageFit="cover"
            buttonLabel="Upload Banner"
            onFileSelected={(file) => {
              setSelectedBannerFile(file);
              if (!file) setForm({ ...form, bannerUrl: '' });
            }}
          />

          {/* Trip Photo Gallery (Optional - hidden everywhere unless added) */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Camera size={14} className="text-brand-600" />
                  Trip Photo Gallery (Optional)
                </label>
                <p className="text-[10px] text-slate-400">
                  Add up to 6 trip/hotel photos. Hidden from client link & PDF if left empty.
                </p>
              </div>
              {(form.galleryUrls || []).length < 6 && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition shrink-0">
                  <Upload size={13} />
                  {uploadingGallery ? 'Uploading…' : 'Add Photos'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={uploadingGallery}
                    onChange={handleGalleryUpload}
                  />
                </label>
              )}
            </div>

            {Array.isArray(form.galleryUrls) && form.galleryUrls.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
                {form.galleryUrls.map((url, idx) => (
                  <div key={idx} className="relative group aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    <img
                      src={resolveStoredUrl(url)}
                      alt={`Trip photo ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          galleryUrls: (prev.galleryUrls || []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center text-[10px] font-bold cursor-pointer transition"
                      title="Remove photo"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-slate-800">Related Trips / Other Itineraries to Show (Optional)</label>
            <p className="text-[10px] text-slate-400">Select other itineraries you want to display at the bottom of this itinerary preview.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 max-h-40 overflow-y-auto p-2 bg-slate-50 border border-slate-100 rounded-xl">
              {(allQuotations || []).filter(q => q.quotationId !== form.quotationId).map(q => (
                <label key={q.quotationId} className="flex items-center gap-2 text-xs text-slate-700 bg-white p-2 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50 transition">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-xs rounded-sm checkbox-primary"
                    checked={(form.relatedQuotations || []).some(rq => rq.quotationId === q.quotationId)}
                    onChange={(e) => {
                      let related = [...(form.relatedQuotations || [])];
                      if (e.target.checked) {
                        related.push({
                          quotationId: q.quotationId,
                          id: q.id,
                          tripName: q.tripName,
                          priceQuote: q.priceQuote,
                          days: q.itineraryDays?.length || 0
                        });
                      } else {
                        related = related.filter(rq => rq.quotationId !== q.quotationId);
                      }
                      setForm({ ...form, relatedQuotations: related });
                    }}
                  />
                  <div className="truncate">
                    <span className="font-semibold">{q.tripName}</span>
                    <span className="text-[10px] text-slate-400 ml-1">({q.itineraryDays?.length || 0}D)</span>
                  </div>
                </label>
              ))}
              {(allQuotations || []).length <= 1 && (
                <div className="col-span-full text-center text-xs text-slate-400 py-4">No other itineraries available to link.</div>
              )}
            </div>
          </div>
        </div>

        {/* Toggle Button for Costing Section - Admin Only */}
        {user?.role === 'ADMIN' && (
          <div className="flex justify-start pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setShowCosting(!showCosting)}
              className="text-xs font-bold text-brand-600 hover:text-brand-700 bg-brand-50 hover:bg-brand-100/70 border border-brand-100 rounded-xl px-4 py-2.5 flex items-center gap-1.5 shadow-sm transition active:scale-[0.98]"
            >
              <IndianRupee size={14} />
              {showCosting ? 'Hide Costing' : 'Add Costing (Internal)'}
            </button>
          </div>
        )}

        {/* Costing Section - Admin Only */}
        {user?.role === 'ADMIN' && showCosting && (
          <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-2xl space-y-4 animate-[fadeIn_0.15s_ease-out]">
            <div className="flex flex-col gap-1.5 w-full max-w-md">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Select Costing</label>
              <select
                value={form.costTemplateId || ''}
                onChange={handleCostTemplateChange}
                className="w-full bg-white text-slate-700 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-brand-500/20 focus:border-brand-500 outline-none shadow-sm cursor-pointer"
              >
                <option value="">Select Costing</option>
                {/* Priority matches for current trip name */}
                {templates
                  .filter(t => form.tripName && t.trip_name.toLowerCase() === form.tripName.toLowerCase())
                  .map(t => (
                    <option key={t.id} value={t.id}>{t.trip_name} - {t.template_name} (Hotel: ₹{t.hotel_cost_per_pax})</option>
                  ))
                }
                {templates.length > 0 && <option disabled>────────── Other Trip Templates ──────────</option>}
                {templates
                  .filter(t => !form.tripName || t.trip_name.toLowerCase() !== form.tripName.toLowerCase())
                  .map(t => (
                    <option key={t.id} value={t.id}>{t.trip_name} - {t.template_name} (Hotel: ₹{t.hotel_cost_per_pax})</option>
                  ))
                }
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Input label="Hotel Cost / Pax (₹)" icon={Home} type="number" min={0} placeholder="e.g. 3000" value={form.hotelCostPerPax || ''} onChange={set('hotelCostPerPax')} />
              <Input label="Flight Cost / Pax (₹)" icon={Plane} type="number" min={0} placeholder="e.g. 5000" value={form.flightCostPerPax || ''} onChange={set('flightCostPerPax')} />
              <Input label="Transport Cost / Pax (₹)" icon={Car} type="number" min={0} placeholder="e.g. 15000" value={form.transportCostPerPax || ''} onChange={set('transportCostPerPax')} />
              <Input label="Other Cost / Pax (₹)" icon={Tag} type="number" min={0} placeholder="e.g. 1000" value={form.otherCostPerPax || ''} onChange={set('otherCostPerPax')} />
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap justify-between items-center gap-3 pt-5 border-t border-slate-200">
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-medium">Fields with * are mandatory</span>
            {isEdit && quotation?.quotationId && (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={async () => {
                  setDownloadingPdf(true);
                  try {
                    const { downloadUrl, fileName } = await quotationService.getQuotationPdfDownloadUrl(quotation.quotationId);
                    triggerDirectDownload(downloadUrl, fileName);
                    setTimeout(() => refreshPlan(), 1600);
                  } catch (err) {
                    toast.error(err?.response?.data?.message || err?.message || 'PDF download failed.');
                  } finally {
                    setDownloadingPdf(false);
                  }
                }}
                title={
                  limits?.maxPdfDownloads > 0
                    ? `Download branded itinerary PDF (${planUsage?.pdfDownloads ?? 0}/${limits.maxPdfDownloads} used this month)`
                    : 'Download branded itinerary PDF'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Download size={13} className={downloadingPdf ? 'animate-bounce' : ''} />
                {downloadingPdf ? 'Preparing PDF…' : 'Download PDF'}
              </button>
            )}
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || brochureBusy || uploadingGallery} className="text-xs gap-1.5">
              {saving ? 'Saving...' : brochureBusy ? 'Processing PDF...' : isEdit ? 'Update Itinerary' : 'Create Itinerary'}
            </Button>
          </div>
        </div>
      </form>
      <ConfirmDialog
        open={Boolean(confirmMissing)}
        onClose={() => setConfirmMissing(null)}
        onConfirm={save}
        danger={false}
        title="Some details are empty"
        message={`Empty: ${joinDetails(confirmMissing || [])}.\n\nAI can send this PDF, but it cannot answer customers about these. It will pass those chats to your team.`}
        confirmText="Save anyway"
        cancelText="Go back and fill"
      />
    </Drawer>
  );
}
