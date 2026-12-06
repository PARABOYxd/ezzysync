import React, { useState, useEffect, useRef } from 'react';
import { QrCode, Smartphone, CheckCircle, RefreshCw, X, AlertCircle, ShieldCheck, Loader2 } from 'lucide-react';
import { whatsappWebService } from '../../services/whatsappWebService';

export default function WhatsAppQRModal({ isOpen, onClose, onConnected }) {
  const [loading, setLoading] = useState(false);
  const connectingRef = useRef(false);
  const [qrCode, setQrCode] = useState(null);
  const [status, setStatus] = useState('disconnected');
  const [linking, setLinking] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState('');

  const fetchStatusAndConnect = async (fresh = false) => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const data = await whatsappWebService.connect({ fresh });
      setStatus(data.status);
      setLinking(Boolean(data.linking));
      setQrCode(data.status === 'qrcode' ? data.qrCode : null);
      if (data.qrError) setError(data.qrError);
      if (data.phoneNumber) setPhoneNumber(data.phoneNumber);
      if (data.status === 'connected') {
        if (onConnected) onConnected(data);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to start WhatsApp Web session.');
    } finally {
      connectingRef.current = false;
      setLoading(false);
    }
  };

  // Escape closes it, like every other panel in the app.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    setQrCode(null);
    setError('');
    setLinking(false);
    fetchStatusAndConnect(false);

    // 1.5s keeps the handshake feeling responsive - the pair -> 515 -> redial
    // sequence resolves in a couple of seconds, and a 3s poll made a finished
    // connection sit unnoticed for most of that time again.
    const interval = setInterval(async () => {
      if (connectingRef.current) return;
      try {
        const data = await whatsappWebService.getStatus();
        if (connectingRef.current) return;
        setStatus(data.status);
        setLinking(Boolean(data.linking));
        if (data.qrError) setError(data.qrError);
        else if (data.status === 'qrcode' || data.status === 'connected') setError('');
        // Drop the QR as soon as we leave the 'qrcode' phase. The backend
        // nulls qr_code_data once the scan lands, so holding on to the old
        // image would leave a dead QR on screen through the whole handshake.
        setQrCode(data.status === 'qrcode' ? data.qrCode : null);
        if (data.phoneNumber) setPhoneNumber(data.phoneNumber);

        if (data.status === 'connected') {
          clearInterval(interval);
          if (onConnected) onConnected(data);
        }
      } catch (e) {}
    }, 1500);

    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const STATUS_PILLS = {
    connected: { label: 'Connected', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400' },
    connecting: { label: linking ? 'Linking' : 'Starting', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400' },
    qrcode: { label: 'Waiting for scan', className: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
    disconnected: { label: 'Not linked', className: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
  };
  const statusPill = STATUS_PILLS[status] || STATUS_PILLS.disconnected;

  // Only show the post-scan "Linking..." screen when we are resuming an
  // already-paired session or completing the 515 post-scan handshake.
  const isConnecting = status === 'connecting' && linking;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-slate-900 dark:text-white">Connect WhatsApp Web</h3>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${statusPill.className}`}>
                  {statusPill.label}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Link your business phone for 24x7 AI & Unlimited CRM chat</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close WhatsApp linking"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-center gap-2.5 text-rose-600 dark:text-rose-400 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {status === 'connected' ? (
            <div className="text-center py-8">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center animate-bounce">
                <CheckCircle className="w-10 h-10" />
              </div>
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">WhatsApp Connected!</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Connected with number: <strong className="text-emerald-600 dark:text-emerald-400">+{phoneNumber}</strong>
              </p>
              <div className="mt-6 flex justify-center">
                <button
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm transition-all shadow-lg shadow-emerald-500/20"
                >
                  Start Chatting & Automations
                </button>
              </div>
            </div>
          ) : isConnecting ? (
            <div className="text-center py-10">
              <div className="relative w-20 h-20 mx-auto mb-5">
                <div className="absolute inset-0 rounded-full border-4 border-emerald-500/15" />
                <Loader2 className="absolute inset-0 m-auto w-20 h-20 text-emerald-500 animate-spin" strokeWidth={1.5} />
                <Smartphone className="absolute inset-0 m-auto w-7 h-7 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">Linking your WhatsApp…</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-xs mx-auto">
                Scan successful. Setting up the secure connection with WhatsApp — this usually takes a few seconds.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 text-[11px] text-amber-700 dark:text-amber-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Please keep this window open and don’t scan again.</span>
              </div>
            </div>
          ) : (
            <div>
              {/* QR Code display */}
              <div className="flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950/50 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                {qrCode ? (
                  <div className="relative group p-3 bg-white rounded-2xl shadow-md">
                    <img src={qrCode} alt="WhatsApp QR Code" className="w-56 h-56 rounded-lg object-contain" />
                    <div className="absolute inset-0 rounded-2xl border-2 border-emerald-500/30 pointer-events-none" />
                  </div>
                ) : status === 'disconnected' && !loading ? (
                  <div className="w-56 h-56 flex flex-col items-center justify-center gap-3 text-slate-500 text-center">
                    <QrCode className="w-8 h-8 text-slate-400" />
                    <span className="text-xs font-medium">
                      {error ? 'Could not start WhatsApp QR session.' : 'The QR code expired before it was scanned.'}
                    </span>
                    <span className="text-[11px] text-slate-400/80">
                      {error ? 'Click below to try again.' : 'Get a new one when your phone is ready.'}
                    </span>
                  </div>
                ) : (
                  <div className="w-56 h-56 flex flex-col items-center justify-center gap-3 text-slate-400">
                    <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
                    <span className="text-xs font-medium">Generating QR code…</span>
                    <span className="text-[11px] text-slate-400/80">Starting a secure WhatsApp session</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => fetchStatusAndConnect(true)}
                  disabled={loading}
                  className="mt-4 flex items-center gap-1.5 text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{status === 'disconnected' ? 'Get a new QR code' : 'Click to reload QR code'}</span>
                </button>
              </div>

              {/* Instructions */}
              <div className="mt-6 space-y-2.5">
                <h5 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">How to connect:</h5>
                <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                  <li className="flex items-start gap-2">
                    <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 font-bold text-[10px] shrink-0 mt-0.5">1</span>
                    <span>Open <strong>WhatsApp</strong> on your phone.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 font-bold text-[10px] shrink-0 mt-0.5">2</span>
                    <span>Tap <strong>Menu (⋮)</strong> on Android or <strong>Settings (⚙️)</strong> on iPhone.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 font-bold text-[10px] shrink-0 mt-0.5">3</span>
                    <span>Tap <strong>Linked Devices</strong> and then tap <strong>Link a Device</strong>.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 font-bold text-[10px] shrink-0 mt-0.5">4</span>
                    <span>Point your phone camera to this QR code to scan and connect.</span>
                  </li>
                </ol>
              </div>

              {/* What this actually does, and what it costs.
                  This used to read "100% Free & Unlimited" with a shield icon,
                  which told an agency the opposite of the truth: linking by QR
                  uses WhatsApp's multi-device protocol outside its business
                  terms, and a number can be restricted for it. Someone
                  connecting the number their business runs on deserves to know
                  that before they scan, not after. */}
              <div className="mt-5 space-y-2.5">
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-800 dark:text-amber-200 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-px" />
                    <span className="font-semibold">Before you link this number</span>
                  </div>
                  <p className="leading-relaxed">
                    This links your number as a WhatsApp companion device, the same way
                    WhatsApp Web does. It works well for replying to customers who message
                    you first — which is all EzzySync does automatically.
                  </p>
                  <p className="leading-relaxed">
                    WhatsApp can restrict numbers used for bulk or unsolicited messaging.
                    To stay on the safe side: start with your normal daily volume for the
                    first week, never message people who have not contacted you, and stop
                    when someone asks you to. EzzySync paces outgoing messages and honours
                    “STOP” automatically.
                  </p>
                  <p className="leading-relaxed">
                    Handling large volumes or sending campaigns? Use the official WhatsApp
                    Business API from Settings instead — no restriction risk.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
