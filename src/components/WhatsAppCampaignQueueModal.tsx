import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Image as ImageIcon,
  MessageSquare,
  Send,
  Share2,
  SkipForward,
  Video,
  XCircle,
} from 'lucide-react';
import {
  composeCampaignMessage,
  formatPhoneWithCountryCode,
  getWhatsAppProvider,
} from '../services/whatsappProvider';
import type {
  CampaignRecipient,
  CampaignRecipientStatus,
  MarketingCampaign,
  WhatsAppMarketingSettings,
} from '../types';
import { fetchAuthenticatedMediaFile } from '../utils/api';
import {
  exportCampaignReportToExcel,
  formatDateTime,
  formatDeliveryStatusLabel,
  formatRecipientStatusLabel,
} from '../utils/excelExport';
import { ModalBackdrop } from './CustomerModals';

interface WhatsAppCampaignQueueModalProps {
  isOpen: boolean;
  authToken: string;
  campaign: MarketingCampaign | null;
  recipients: CampaignRecipient[];
  settings: WhatsAppMarketingSettings;
  onClose: () => void;
  onUpdateRecipient: (
    campaignId: number,
    recipientId: number,
    status: CampaignRecipientStatus,
    notes?: string
  ) => Promise<void>;
  onDispatchBusinessApi?: (campaignId: number) => Promise<void>;
  onCompleteCampaign: (campaignId: number) => Promise<void>;
  onToast: (message: string) => void;
}

export function WhatsAppCampaignQueueModal({
  isOpen,
  authToken,
  campaign,
  recipients,
  settings,
  onClose,
  onUpdateRecipient,
  onDispatchBusinessApi,
  onCompleteCampaign,
  onToast,
}: WhatsAppCampaignQueueModalProps) {
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [busyRecipientId, setBusyRecipientId] = useState<number | null>(null);
  const [dispatchingApi, setDispatchingApi] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [shareHint, setShareHint] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !campaign || campaign.mediaItems.length === 0) {
      setMediaFiles([]);
      setShareHint(null);
      return;
    }

    let cancelled = false;
    setMediaLoading(true);
    Promise.all(
      campaign.mediaItems.map((item) => fetchAuthenticatedMediaFile(authToken, item))
    )
      .then((results) => {
        if (!cancelled) {
          setMediaFiles(results.filter((f): f is File => f !== null));
        }
      })
      .catch(() => {
        if (!cancelled) setMediaFiles([]);
      })
      .finally(() => {
        if (!cancelled) setMediaLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, authToken, campaign?.id, campaign?.mediaItems.length]);

  useEffect(() => {
    setDispatchError(null);
  }, [isOpen, campaign?.id]);

  if (!isOpen || !campaign) return null;

  const provider = getWhatsAppProvider(campaign.providerMode);
  const canShareFilesNatively = provider.canShareFilesNatively(mediaFiles);
  const nextPendingRecipient = recipients.find((r) => r.status === 'pending') ?? null;
  const hasPendingOrFailed = recipients.some(
    (r) => r.status === 'pending' || r.status === 'failed'
  );
  const canUseBusinessApi =
    settings.providerMode === 'business_cloud_api' &&
    Boolean(settings.phoneNumberId) &&
    (settings.hasAccessToken || settings.usesEnvCredentials);

  async function handleOpenWhatsApp(recipient: CampaignRecipient) {
    const message = composeCampaignMessage({
      messageText: campaign!.messageText,
      offerDetails: campaign!.offerDetails,
      websiteLink: campaign!.websiteLink,
      customerName: recipient.customerName,
      businessName: settings.businessName,
    });

    const url = provider.buildClickToChatUrl(
      recipient.contactNumber,
      message,
      settings.countryCode
    );
    window.open(url, '_blank', 'noopener,noreferrer');

    if (recipient.status === 'pending' || recipient.status === 'not_processed') {
      setBusyRecipientId(recipient.id);
      try {
        await onUpdateRecipient(campaign!.id, recipient.id, 'opened');
      } finally {
        setBusyRecipientId(null);
      }
    }
  }

  async function handleNativeShareMedia(recipient?: CampaignRecipient) {
    if (mediaFiles.length === 0) return;
    const message = composeCampaignMessage({
      messageText: campaign!.messageText,
      offerDetails: campaign!.offerDetails,
      websiteLink: campaign!.websiteLink,
      customerName: recipient?.customerName,
      businessName: settings.businessName,
    });
    const res = await provider.shareFilesNatively({
      files: mediaFiles,
      title: `${settings.businessName || 'MM Mart'} — ${campaign!.name}`,
      text: message,
    });
    if (res.shared) {
      setShareHint('Media shared using device share sheet.');
      if (recipient && recipient.status === 'pending') {
        await onUpdateRecipient(campaign!.id, recipient.id, 'opened');
      }
    } else if (res.reason) {
      setShareHint(res.reason);
    }
  }

  function handleDownloadMediaFile(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleStatusChange(
    recipient: CampaignRecipient,
    status: CampaignRecipientStatus
  ) {
    setBusyRecipientId(recipient.id);
    try {
      await onUpdateRecipient(campaign!.id, recipient.id, status);
    } finally {
      setBusyRecipientId(null);
    }
  }

  async function handleBusinessApiDispatch() {
    if (!onDispatchBusinessApi) return;
    setDispatchError(null);
    setDispatchingApi(true);
    try {
      await onDispatchBusinessApi(campaign!.id);
    } catch (err) {
      setDispatchError(
        err instanceof Error
          ? err.message
          : 'Unable to dispatch via WhatsApp Business Cloud API.'
      );
    } finally {
      setDispatchingApi(false);
    }
  }

  async function handleFinalize() {
    setCompleting(true);
    try {
      await onCompleteCampaign(campaign!.id);
      onToast(`Finalized campaign ${campaign!.campaignCode}.`);
    } finally {
      setCompleting(false);
    }
  }

  async function handleExportExcel() {
    const filename = await exportCampaignReportToExcel(campaign!, recipients);
    onToast(`Downloaded ${filename}.`);
  }

  return (
    <ModalBackdrop
      title={`WhatsApp Business Campaign: ${campaign.name}`}
      subtitle={`${campaign.campaignCode} · ${
        campaign.providerMode === 'business_cloud_api'
          ? 'WhatsApp Business Cloud API Dispatch'
          : 'WhatsApp Business App Sharing Queue'
      }`}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-5">
        {/* WhatsApp Business Mode Banner */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-green-900 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">
                {canUseBusinessApi
                  ? 'WhatsApp Business Cloud API Ready'
                  : 'WhatsApp Business App Sharing Mode'}
              </p>
              <p>
                {canUseBusinessApi
                  ? 'Send messages automatically to all pending consented recipients using your WhatsApp Business Cloud API credentials, or open individual chats in WhatsApp Business.'
                  : 'Click Open WhatsApp Business to launch a prefilled customer conversation in WhatsApp Business and confirm delivery, or configure Cloud API credentials in WhatsApp Business Settings for automated dispatch.'}
              </p>
            </div>
          </div>

          {onDispatchBusinessApi && hasPendingOrFailed && (
            <button
              type="button"
              disabled={dispatchingApi}
              onClick={handleBusinessApiDispatch}
              className="h-10 px-4 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {dispatchingApi ? 'Sending via Business API...' : 'Send via Business API'}
              </span>
            </button>
          )}
        </div>

        {dispatchError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
          >
            {dispatchError}
          </div>
        )}

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Selected</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
              {campaign.selectedCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Opened Chat</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
              {campaign.openedCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Sent / Handed Off</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-green-900">
              {campaign.handedOffCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Failed</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-red-700">
              {campaign.failedCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Pending / Skipped</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-700">
              {campaign.pendingCount + campaign.notProcessedCount}
            </div>
          </div>
        </div>

        {/* Promotional Media Sharing Box */}
        {campaign.mediaItems.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Promotional Posters & Videos ({campaign.mediaItems.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Share attachments using your device share sheet or download them to attach inside WhatsApp Business.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={mediaLoading || mediaFiles.length === 0}
                  onClick={() => handleNativeShareMedia(nextPendingRecipient ?? undefined)}
                  className="h-9 px-3.5 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {canShareFilesNatively
                      ? 'Share Media via Device'
                      : 'Share / Download Media'}
                  </span>
                </button>
              </div>
            </div>

            {shareHint && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {shareHint}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {mediaFiles.map((file, idx) => (
                <button
                  key={`${file.name}-${idx}`}
                  type="button"
                  onClick={() => handleDownloadMediaFile(file)}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  {file.type.startsWith('video/') ? (
                    <Video className="h-3.5 w-3.5 text-green-900" aria-hidden="true" />
                  ) : (
                    <ImageIcon className="h-3.5 w-3.5 text-green-900" aria-hidden="true" />
                  )}
                  <span className="max-w-[180px] truncate">{file.name}</span>
                  <Download className="h-3 w-3 text-slate-500" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Next Pending Quick Bar */}
        {nextPendingRecipient && (
          <div className="rounded-xl border border-green-900/30 bg-green-50/50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-green-900">Next Pending Recipient</div>
              <div className="text-sm font-bold text-slate-900 truncate">
                {nextPendingRecipient.customerName || 'Unnamed Customer'} ·{' '}
                <span className="font-mono tabular-nums">
                  {
                    formatPhoneWithCountryCode(
                      nextPendingRecipient.contactNumber,
                      settings.countryCode
                    ).e164
                  }
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleOpenWhatsApp(nextPendingRecipient)}
              className="h-10 px-4 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>Open Next in WhatsApp Business</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Recipient-by-Recipient Queue */}
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="divide-y divide-slate-100">
            {recipients.map((rec, index) => {
              const formatted = formatPhoneWithCountryCode(
                rec.contactNumber,
                settings.countryCode
              );
              const isBusy = busyRecipientId === rec.id;

              return (
                <div
                  key={rec.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        #{String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {rec.customerName || (
                          <span className="font-normal text-slate-400 italic">
                            Unnamed Customer
                          </span>
                        )}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                        {formatted.e164 || rec.contactNumber}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          rec.status === 'handed_off'
                            ? 'text-green-900'
                            : rec.status === 'failed'
                              ? 'text-red-700'
                              : rec.status === 'opened'
                                ? 'text-amber-800'
                                : 'text-slate-500'
                        }`}
                      >
                        {formatRecipientStatusLabel(rec.status)}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">
                        Delivery: {formatDeliveryStatusLabel(rec.deliveryStatus)}
                      </span>
                      {rec.initiatedAt && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {formatDateTime(rec.initiatedAt)}
                          </span>
                        </>
                      )}
                    </div>

                    {rec.notes && (
                      <div className="text-xs text-slate-500 truncate max-w-xl">{rec.notes}</div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleOpenWhatsApp(rec)}
                      className="h-9 px-3 rounded-lg border border-green-900 bg-white text-xs font-semibold text-green-900 hover:bg-green-50 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Business Chat</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || rec.status === 'handed_off'}
                      onClick={() => handleStatusChange(rec, 'handed_off')}
                      className="h-9 px-3 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark Sent</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || rec.status === 'failed'}
                      onClick={() => handleStatusChange(rec, 'failed')}
                      className="h-9 px-2.5 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Failed</span>
                    </button>

                    {rec.status === 'pending' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(rec, 'not_processed')}
                        className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                      >
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Skip</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleExportExcel}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-green-900 hover:text-green-900 inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-green-900" aria-hidden="true" />
            <span>Export Campaign Report (.xlsx)</span>
          </button>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close Queue
            </button>
            {campaign.status !== 'completed' && (
              <button
                type="button"
                disabled={completing}
                onClick={handleFinalize}
                className="h-10 px-4 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 disabled:opacity-50"
              >
                {completing ? 'Finalizing...' : 'Complete Campaign'}
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
