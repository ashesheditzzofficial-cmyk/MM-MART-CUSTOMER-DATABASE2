import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Layers,
  Link as LinkIcon,
  MessageSquare,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  ShieldOff,
  Store,
  Trash2,
  UserCheck,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import {
  composeCampaignMessage,
  formatPhoneWithCountryCode,
  isValidHttpUrl,
  normalizeCountryCode,
} from '../services/whatsappProvider';
import type {
  ActivityLogEntry,
  CampaignMediaItem,
  CampaignRecipient,
  CampaignRecipientStatus,
  ConsentStatus,
  Customer,
  MarketingCampaign,
  MarketingDashboardSummary,
  SuppressionEntry,
  WhatsAppMarketingSettings,
  WhatsAppProviderMode,
} from '../types';
import {
  completeCampaign,
  createMarketingCampaign,
  dispatchCampaignViaBusinessApi,
  fetchCampaignDetail,
  fetchMarketingDashboard,
  saveMarketingSettings,
  updateCampaignRecipientStatus,
  uploadCampaignMedia,
} from '../utils/api';
import { exportCampaignReportToExcel, formatDateTime } from '../utils/excelExport';
import { ModalBackdrop } from './CustomerModals';
import { WhatsAppCampaignQueueModal } from './WhatsAppCampaignQueueModal';

type MarketingTab = 'overview' | 'create' | 'history' | 'settings';

interface LocalMediaPreview {
  item: CampaignMediaItem;
  previewUrl: string;
}

interface WhatsAppMarketingViewProps {
  authToken: string;
  customers: Customer[];
  initialTab?: MarketingTab;
  onUpdateCustomerPreferences: (
    customer: Customer,
    patch: { whatsappConsent?: ConsentStatus; reason?: string }
  ) => Promise<void>;
  onToast: (message: string) => void;
}

const EMPTY_SUMMARY: MarketingDashboardSummary = {
  totalCustomers: 0,
  consentedCustomers: 0,
  eligibleContacts: 0,
  totalCampaigns: 0,
  messagesInitiated: 0,
  successfulHandoffs: 0,
  failedAttempts: 0,
  pendingMessages: 0,
};

const DEFAULT_SETTINGS: WhatsAppMarketingSettings = {
  businessWhatsAppNumber: '',
  countryCode: '+91',
  formattedWhatsAppNumber: '',
  providerMode: 'business_app_click_to_chat',
  businessName: 'MM Mart',
  phoneNumberId: '',
  wabaId: '',
  defaultTemplateName: '',
  defaultTemplateLanguage: 'en_US',
  hasAccessToken: false,
  accessTokenPreview: '',
  usesEnvCredentials: false,
  updatedAt: '',
};

export function WhatsAppMarketingView({
  authToken,
  customers,
  initialTab = 'overview',
  onUpdateCustomerPreferences,
  onToast,
}: WhatsAppMarketingViewProps) {
  const [activeTab, setActiveTab] = useState<MarketingTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<MarketingDashboardSummary>(EMPTY_SUMMARY);
  const [settings, setSettings] = useState<WhatsAppMarketingSettings>(DEFAULT_SETTINGS);
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);
  const [suppressionList, setSuppressionList] = useState<SuppressionEntry[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);

  // WhatsApp Business Settings form state
  const [businessNameInput, setBusinessNameInput] = useState('MM Mart');
  const [countryCodeInput, setCountryCodeInput] = useState('+91');
  const [waNumberInput, setWaNumberInput] = useState('');
  const [providerModeInput, setProviderModeInput] =
    useState<WhatsAppProviderMode>('business_app_click_to_chat');
  const [phoneNumberIdInput, setPhoneNumberIdInput] = useState('');
  const [wabaIdInput, setWabaIdInput] = useState('');
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [templateLangInput, setTemplateLangInput] = useState('en_US');
  const [accessTokenInput, setAccessTokenInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Create campaign form state
  const [campaignName, setCampaignName] = useState('');
  const [messageText, setMessageText] = useState('');
  const [offerDetails, setOfferDetails] = useState('');
  const [websiteLink, setWebsiteLink] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<LocalMediaPreview[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [campaignFormError, setCampaignFormError] = useState<string | null>(null);

  // Recipient selection state — ALL eligible contacts are selected by default
  const [recipientSearch, setRecipientSearch] = useState('');
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<number>>(new Set());
  const knownEligibleIdsRef = useRef<Set<number>>(new Set());
  const [confirmLaunchOpen, setConfirmLaunchOpen] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);

  // Active Queue Modal state
  const [queueOpen, setQueueOpen] = useState(false);
  const [activeCampaign, setActiveCampaign] = useState<MarketingCampaign | null>(null);
  const [activeRecipients, setActiveRecipients] = useState<CampaignRecipient[]>([]);

  // Suppression search
  const [optOutSearch, setOptOutSearch] = useState('');

  async function refreshDashboard() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMarketingDashboard(authToken);
      setSummary(data.summary);
      setSettings(data.settings);
      setBusinessNameInput(data.settings.businessName || 'MM Mart');
      setCountryCodeInput(data.settings.countryCode || '+91');
      setWaNumberInput(data.settings.businessWhatsAppNumber || '');
      setProviderModeInput(data.settings.providerMode);
      setPhoneNumberIdInput(data.settings.phoneNumberId || '');
      setWabaIdInput(data.settings.wabaId || '');
      setTemplateNameInput(data.settings.defaultTemplateName || '');
      setTemplateLangInput(data.settings.defaultTemplateLanguage || 'en_US');
      setCampaigns(data.campaigns);
      setSuppressionList(data.suppressionList);
      setActivityLogs(data.activityLogs);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load WhatsApp Business Marketing dashboard.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshDashboard();
  }, [authToken]);

  useEffect(() => {
    return () => {
      uploadedMedia.forEach((m) => URL.revokeObjectURL(m.previewUrl));
    };
  }, []);

  const suppressedPhones = useMemo(
    () => new Set(suppressionList.map((s) => s.normalizedPhone)),
    [suppressionList]
  );

  // Only customers with explicit active WhatsApp consent and NOT on suppression list are eligible
  const eligibleCustomers = useMemo(
    () =>
      customers.filter(
        (c) =>
          c.whatsappConsent === 'yes' && !suppressedPhones.has(c.normalizedPhone)
      ),
    [customers, suppressedPhones]
  );

  // Default-select all eligible customers on load and automatically include newly added eligible customers,
  // while removing any customer who opted out
  useEffect(() => {
    const eligibleIds = new Set(eligibleCustomers.map((c) => c.id));
    setSelectedCustomerIds((prev) => {
      const next = new Set<number>();
      prev.forEach((id) => {
        if (eligibleIds.has(id)) {
          next.add(id);
        }
      });
      eligibleIds.forEach((id) => {
        if (!knownEligibleIdsRef.current.has(id)) {
          next.add(id);
        }
      });
      knownEligibleIdsRef.current = eligibleIds;
      return next;
    });
  }, [eligibleCustomers]);

  const filteredEligibleCustomers = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    const qDigits = recipientSearch.replace(/\D/g, '');
    return eligibleCustomers.filter((c) => {
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.contactNumber.toLowerCase().includes(q) ||
        (qDigits.length > 0 && c.normalizedPhone.includes(qDigits)) ||
        c.customerCode.toLowerCase().includes(q)
      );
    });
  }, [eligibleCustomers, recipientSearch]);

  const selectedRecipientsList = useMemo(
    () => eligibleCustomers.filter((c) => selectedCustomerIds.has(c.id)),
    [eligibleCustomers, selectedCustomerIds]
  );

  const previewComposedText = useMemo(
    () =>
      composeCampaignMessage({
        messageText: messageText || 'Your MM Mart promotional message will appear here...',
        offerDetails,
        websiteLink,
        customerName: selectedRecipientsList[0]?.fullName || 'Valued Customer',
        businessName: settings.businessName,
      }),
    [messageText, offerDetails, websiteLink, selectedRecipientsList, settings.businessName]
  );

  const settingsPreviewFormatted = useMemo(
    () => formatPhoneWithCountryCode(waNumberInput, countryCodeInput).e164,
    [waNumberInput, countryCodeInput]
  );

  const isCloudApiReady =
    settings.providerMode === 'business_cloud_api' &&
    Boolean(settings.phoneNumberId) &&
    (settings.hasAccessToken || settings.usesEnvCredentials);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await saveMarketingSettings(authToken, {
        businessWhatsAppNumber: waNumberInput,
        countryCode: normalizeCountryCode(countryCodeInput),
        providerMode: providerModeInput,
        businessName: businessNameInput.trim() || 'MM Mart',
        phoneNumberId: phoneNumberIdInput.trim(),
        wabaId: wabaIdInput.trim(),
        defaultTemplateName: templateNameInput.trim(),
        defaultTemplateLanguage: templateLangInput.trim() || 'en_US',
        ...(accessTokenInput.trim() ? { accessToken: accessTokenInput.trim() } : {}),
      });
      setSettings(res.settings);
      setAccessTokenInput('');
      onToast(
        res.settings.providerMode === 'business_cloud_api'
          ? 'Saved WhatsApp Business Cloud API configuration.'
          : res.settings.formattedWhatsAppNumber
            ? `Saved WhatsApp Business number: ${res.settings.formattedWhatsAppNumber}`
            : 'Saved WhatsApp Business configuration.'
      );
      await refreshDashboard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save WhatsApp Business settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleClearAccessToken() {
    setSavingSettings(true);
    try {
      const res = await saveMarketingSettings(authToken, {
        businessWhatsAppNumber: waNumberInput,
        countryCode: normalizeCountryCode(countryCodeInput),
        providerMode: 'business_app_click_to_chat',
        businessName: businessNameInput.trim() || 'MM Mart',
        phoneNumberId: phoneNumberIdInput.trim(),
        wabaId: wabaIdInput.trim(),
        defaultTemplateName: templateNameInput.trim(),
        defaultTemplateLanguage: templateLangInput.trim() || 'en_US',
        clearAccessToken: true,
      });
      setSettings(res.settings);
      setProviderModeInput(res.settings.providerMode);
      setAccessTokenInput('');
      onToast('Cleared saved Cloud API access token.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to clear access token.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleMediaUpload(e: ChangeEvent<HTMLInputElement>, expectedKind: 'image' | 'video') {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setCampaignFormError(null);
    setUploadingMedia(true);
    try {
      for (const file of files) {
        if (expectedKind === 'image' && !file.type.startsWith('image/')) {
          setCampaignFormError('Please upload valid image files (PNG, JPG, WEBP, GIF).');
          continue;
        }
        if (expectedKind === 'video' && !file.type.startsWith('video/')) {
          setCampaignFormError('Please upload valid video files (MP4, WEBM, MOV).');
          continue;
        }
        if (file.size > 15 * 1024 * 1024) {
          setCampaignFormError(`"${file.name}" exceeds the 15MB media file limit.`);
          continue;
        }
        const res = await uploadCampaignMedia(authToken, file);
        const previewUrl = URL.createObjectURL(file);
        setUploadedMedia((prev) => [...prev, { item: res.media, previewUrl }]);
      }
    } catch (err) {
      setCampaignFormError(
        err instanceof Error ? err.message : 'Could not upload promotional media.'
      );
    } finally {
      setUploadingMedia(false);
    }
  }

  function removeUploadedMedia(mediaId: string) {
    setUploadedMedia((prev) => {
      const target = prev.find((m) => m.item.id === mediaId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((m) => m.item.id !== mediaId);
    });
  }

  function toggleRecipient(customerId: number) {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) {
        next.delete(customerId);
      } else {
        next.add(customerId);
      }
      return next;
    });
  }

  function selectAllFilteredEligible() {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      filteredEligibleCustomers.forEach((c) => next.add(c.id));
      return next;
    });
  }

  function selectAllEligible() {
    setSelectedCustomerIds(new Set(eligibleCustomers.map((c) => c.id)));
  }

  function clearSelectedRecipients() {
    setSelectedCustomerIds(new Set());
  }

  function handleRequestLaunchCampaign() {
    setCampaignFormError(null);
    if (campaignName.trim().length < 3) {
      setCampaignFormError('Please enter a Campaign Name (at least 3 characters).');
      return;
    }
    if (messageText.trim().length < 3) {
      setCampaignFormError('Please enter the promotional message text.');
      return;
    }
    if (websiteLink.trim() && !isValidHttpUrl(websiteLink)) {
      setCampaignFormError('Website link must be a valid URL starting with http:// or https://.');
      return;
    }
    if (selectedRecipientsList.length === 0) {
      setCampaignFormError('Select at least one eligible consented customer before launching.');
      return;
    }
    setConfirmLaunchOpen(true);
  }

  async function handleConfirmCreateAndLaunch() {
    setCreatingCampaign(true);
    setCampaignFormError(null);
    try {
      const res = await createMarketingCampaign(authToken, {
        name: campaignName.trim(),
        messageText: messageText.trim(),
        offerDetails: offerDetails.trim(),
        websiteLink: websiteLink.trim(),
        mediaItems: uploadedMedia.map((m) => m.item),
        recipientIds: selectedRecipientsList.map((c) => c.id),
      });

      setConfirmLaunchOpen(false);
      setCampaignName('');
      setMessageText('');
      setOfferDetails('');
      setWebsiteLink('');
      uploadedMedia.forEach((m) => URL.revokeObjectURL(m.previewUrl));
      setUploadedMedia([]);
      // Keep all eligible customers selected by default for subsequent campaigns
      setSelectedCustomerIds(new Set(eligibleCustomers.map((c) => c.id)));

      if (isCloudApiReady) {
        try {
          const dispatched = await dispatchCampaignViaBusinessApi(authToken, res.campaign.id);
          setActiveCampaign(dispatched.campaign);
          setActiveRecipients(dispatched.recipients);
          setQueueOpen(true);
          await refreshDashboard();
          onToast(
            `Dispatched campaign ${dispatched.campaign.campaignCode}: ${dispatched.sentCount} sent, ${dispatched.failedCount} failed.`
          );
          return;
        } catch (apiErr) {
          onToast(
            apiErr instanceof Error
              ? apiErr.message
              : 'Campaign created. Open queue to retry WhatsApp Business dispatch.'
          );
        }
      }

      setActiveCampaign(res.campaign);
      setActiveRecipients(res.recipients);
      setQueueOpen(true);
      await refreshDashboard();
      onToast(
        `Created WhatsApp Business campaign ${res.campaign.campaignCode} (${res.recipients.length} recipients).`
      );
    } catch (err) {
      setConfirmLaunchOpen(false);
      setCampaignFormError(
        err instanceof Error ? err.message : 'Unable to create campaign. Please try again.'
      );
    } finally {
      setCreatingCampaign(false);
    }
  }

  async function handleOpenQueueForCampaign(campaignId: number) {
    try {
      const detail = await fetchCampaignDetail(authToken, campaignId);
      setActiveCampaign(detail.campaign);
      setActiveRecipients(detail.recipients);
      setQueueOpen(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load campaign queue.');
    }
  }

  async function handleUpdateRecipient(
    campaignId: number,
    recipientId: number,
    status: CampaignRecipientStatus,
    notes?: string
  ) {
    const res = await updateCampaignRecipientStatus(authToken, campaignId, recipientId, {
      status,
      notes,
    });
    setActiveCampaign(res.campaign);
    setActiveRecipients(res.recipients);
    setSummary(res.summary);
    setCampaigns((prev) =>
      prev.map((c) => (c.id === res.campaign.id ? res.campaign : c))
    );
  }

  async function handleDispatchBusinessApi(campaignId: number) {
    const res = await dispatchCampaignViaBusinessApi(authToken, campaignId);
    setActiveCampaign(res.campaign);
    setActiveRecipients(res.recipients);
    setSummary(res.summary);
    setCampaigns((prev) =>
      prev.map((c) => (c.id === res.campaign.id ? res.campaign : c))
    );
    onToast(`WhatsApp Business API: ${res.sentCount} sent, ${res.failedCount} failed.`);
  }

  async function handleCompleteCampaign(campaignId: number) {
    const res = await completeCampaign(authToken, campaignId);
    setActiveCampaign(res.campaign);
    setActiveRecipients(res.recipients);
    setSummary(res.summary);
    setCampaigns((prev) =>
      prev.map((c) => (c.id === res.campaign.id ? res.campaign : c))
    );
    await refreshDashboard();
  }

  async function handleExportHistoryCampaign(campaign: MarketingCampaign) {
    try {
      const detail = await fetchCampaignDetail(authToken, campaign.id);
      const filename = await exportCampaignReportToExcel(detail.campaign, detail.recipients);
      onToast(`Downloaded ${filename}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to export campaign report.');
    }
  }

  const consentedActiveCustomersForOptOut = useMemo(() => {
    const q = optOutSearch.trim().toLowerCase();
    const qDigits = optOutSearch.replace(/\D/g, '');
    return customers
      .filter((c) => c.whatsappConsent === 'yes' && !suppressedPhones.has(c.normalizedPhone))
      .filter((c) => {
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.contactNumber.toLowerCase().includes(q) ||
          (qDigits.length > 0 && c.normalizedPhone.includes(qDigits))
        );
      })
      .slice(0, 12);
  }, [customers, suppressedPhones, optOutSearch]);

  const tabs: Array<{ id: MarketingTab; label: string; icon: typeof MessageSquare }> = [
    { id: 'overview', label: 'Dashboard', icon: Layers },
    { id: 'create', label: 'Create Campaign', icon: Plus },
    { id: 'history', label: 'Campaign History', icon: History },
    { id: 'settings', label: 'Business Settings & Opt-Outs', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      {/* Workspace Header & Sub-Navigation */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900">
            MM Mart WhatsApp Business Marketing
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {settings.providerMode === 'business_cloud_api'
              ? 'WhatsApp Business Cloud API'
              : 'WhatsApp Business App'}
            {settings.formattedWhatsAppNumber
              ? ` · Sender: ${settings.formattedWhatsAppNumber}`
              : ' · Configure your WhatsApp Business number & credentials in settings'}
          </p>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
          role="tablist"
          aria-label="WhatsApp Business Marketing Sections"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-green-900 text-white'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void refreshDashboard()}
            className="text-xs font-semibold underline shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* TAB 1: OVERVIEW (8 KPI Metrics + Quick Actions) */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <section aria-label="WhatsApp Business marketing statistics">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Total Registered Customers</span>
                  <Users className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {loading ? '—' : summary.totalCustomers}
                </div>
                <p className="mt-1 text-xs text-slate-500">All customers in database</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>WhatsApp Marketing Consent</span>
                  <UserCheck className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {loading ? '—' : summary.consentedCustomers}
                </div>
                <p className="mt-1 text-xs text-slate-500">Customers who agreed (Yes)</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Total Eligible Contacts</span>
                  <MessageSquare className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-green-900">
                  {loading ? '—' : summary.eligibleContacts}
                </div>
                <p className="mt-1 text-xs text-slate-500">Pre-selected for campaigns</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Total Campaigns Created</span>
                  <Send className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {loading ? '—' : summary.totalCampaigns}
                </div>
                <p className="mt-1 text-xs text-slate-500">Promotional campaigns saved</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Total Messages Initiated</span>
                  <ExternalLink className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {loading ? '—' : summary.messagesInitiated}
                </div>
                <p className="mt-1 text-xs text-slate-500">WhatsApp Business dispatches</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Successful Dispatches</span>
                  <CheckCircle2 className="h-4 w-4 text-green-900" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-green-900">
                  {loading ? '—' : summary.successfulHandoffs}
                </div>
                <p className="mt-1 text-xs text-slate-500">Sent via Business API or app</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Failed Attempts</span>
                  <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-red-700">
                  {loading ? '—' : summary.failedAttempts}
                </div>
                <p className="mt-1 text-xs text-slate-500">Could not deliver or share</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Pending Messages</span>
                  <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {loading ? '—' : summary.pendingMessages}
                </div>
                <p className="mt-1 text-xs text-slate-500">Awaiting dispatch</p>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* WhatsApp Business Setup Card */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    WhatsApp Business Setup
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Supports WhatsApp Business Cloud API & WhatsApp Business App.
                  </p>
                </div>
                <Briefcase className="h-5 w-5 text-green-900 shrink-0" aria-hidden="true" />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-1.5 text-sm">
                <div className="text-xs text-slate-500">Business Display Name & Number</div>
                <div className="font-mono font-bold text-slate-900 tabular-nums">
                  {settings.businessName || 'MM Mart'} ·{' '}
                  {settings.formattedWhatsAppNumber || 'Number not set'}
                </div>
                <div className="text-xs text-slate-600">
                  Mode:{' '}
                  <span className="font-semibold text-green-900">
                    {settings.providerMode === 'business_cloud_api'
                      ? 'WhatsApp Business Cloud API'
                      : 'WhatsApp Business App'}
                  </span>
                  {settings.phoneNumberId ? ` · Phone ID: ${settings.phoneNumberId}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('create')}
                  className="h-10 px-4 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center gap-1.5"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create New Campaign</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Configure Business Account
                </button>
              </div>
            </div>

            {/* Recent Campaigns */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Recent Campaigns</h3>
                  <p className="text-xs text-slate-500">
                    Dispatch pending recipients or download Excel campaign reports
                  </p>
                </div>
                {campaigns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className="text-xs font-semibold text-green-900 hover:underline"
                  >
                    View All History
                  </button>
                )}
              </div>

              {campaigns.length === 0 ? (
                <div className="py-6 text-sm text-slate-500">
                  No WhatsApp Business campaigns created yet. Create your first promotional
                  campaign to message consented MM Mart customers.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {campaigns.slice(0, 4).map((camp) => (
                    <div
                      key={camp.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {camp.name}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {camp.campaignCode} · {camp.handedOffCount}/{camp.selectedCount} sent ·{' '}
                          {camp.openedCount} opened · {camp.pendingCount + camp.notProcessedCount}{' '}
                          pending
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenQueueForCampaign(camp.id)}
                          className="h-8 px-3 rounded-lg border border-green-900 text-xs font-semibold text-green-900 hover:bg-green-50"
                        >
                          {camp.pendingCount > 0 ? 'Process Queue' : 'View Queue'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CREATE CAMPAIGN & RECIPIENT SELECTION */}
      {activeTab === 'create' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Campaign Composer + Eligible Recipient Selection */}
          <div className="xl:col-span-7 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">
                  1. Campaign Details & Promotional Media
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Compose your MM Mart WhatsApp Business promotion, attach posters or videos, and preview before sending.
                </p>
              </div>

              {campaignFormError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {campaignFormError}
                </div>
              )}

              <div>
                <label
                  htmlFor="campaign-name"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Campaign Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="campaign-name"
                  type="text"
                  maxLength={120}
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g., Weekend Grocery Super Saver"
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
              </div>

              <div>
                <label
                  htmlFor="campaign-message"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Promotional Message Text <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="campaign-message"
                  rows={4}
                  maxLength={2000}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Write your promotional offer or store announcement for MM Mart customers..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
                <div className="mt-1 text-right font-mono text-xs text-slate-400 tabular-nums">
                  {messageText.length} / 2000
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="campaign-offer"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Offer Details <span className="text-xs font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    id="campaign-offer"
                    type="text"
                    maxLength={500}
                    value={offerDetails}
                    onChange={(e) => setOfferDetails(e.target.value)}
                    placeholder="e.g., Flat 15% OFF on orders above ₹999"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="campaign-link"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Website Link <span className="text-xs font-normal text-slate-400">(Optional)</span>
                  </label>
                  <div className="relative">
                    <LinkIcon
                      className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="campaign-link"
                      type="url"
                      value={websiteLink}
                      onChange={(e) => setWebsiteLink(e.target.value)}
                      placeholder="https://mmmart.example.com"
                      className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                    />
                  </div>
                </div>
              </div>

              {/* Posters / Images & Videos Upload */}
              <div className="space-y-3 pt-1">
                <span className="block text-sm font-semibold text-slate-800">
                  Promotional Posters, Images & Videos{' '}
                  <span className="text-xs font-normal text-slate-400">(Optional, max 15MB each)</span>
                </span>
                <div className="flex flex-wrap gap-3">
                  <label className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-green-900 hover:text-green-900 cursor-pointer inline-flex items-center gap-2 transition-colors">
                    <ImageIcon className="h-4 w-4 text-green-900" aria-hidden="true" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Upload Poster / Images'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingMedia}
                      onChange={(e) => handleMediaUpload(e, 'image')}
                      className="sr-only"
                    />
                  </label>

                  <label className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-green-900 hover:text-green-900 cursor-pointer inline-flex items-center gap-2 transition-colors">
                    <Video className="h-4 w-4 text-green-900" aria-hidden="true" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Upload Promotional Video'}</span>
                    <input
                      type="file"
                      accept="video/*"
                      multiple
                      disabled={uploadingMedia}
                      onChange={(e) => handleMediaUpload(e, 'video')}
                      className="sr-only"
                    />
                  </label>
                </div>

                {uploadedMedia.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                    {uploadedMedia.map((m) => (
                      <div
                        key={m.item.id}
                        className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 relative"
                      >
                        {m.item.kind === 'image' ? (
                          <img
                            src={m.previewUrl}
                            alt={m.item.name}
                            className="w-full h-24 object-cover"
                          />
                        ) : (
                          <video
                            src={m.previewUrl}
                            className="w-full h-24 object-cover"
                            controls
                          />
                        )}
                        <div className="p-2 flex items-center justify-between gap-2 bg-white border-t border-slate-100">
                          <span className="text-xs text-slate-700 truncate">{m.item.name}</span>
                          <button
                            type="button"
                            onClick={() => removeUploadedMedia(m.item.id)}
                            aria-label={`Remove ${m.item.name}`}
                            className="text-red-700 hover:text-red-900 shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 2. Eligible Recipient Selector (All Eligible Selected By Default) */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    2. Eligible Recipients ({selectedRecipientsList.length} of{' '}
                    {eligibleCustomers.length} selected)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    All eligible consented customers are selected by default. Opted-out customers are automatically excluded.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={eligibleCustomers.length === 0}
                    onClick={selectAllEligible}
                    className="h-9 px-3 rounded-lg border border-green-900 bg-white text-xs font-semibold text-green-900 hover:bg-green-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    Select All Eligible ({eligibleCustomers.length})
                  </button>
                  {selectedCustomerIds.size > 0 && (
                    <button
                      type="button"
                      onClick={clearSelectedRecipients}
                      className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  placeholder="Search eligible customers by name, mobile number, or ID..."
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-green-900 focus:outline-none"
                />
              </div>

              {filteredEligibleCustomers.length > 0 && (
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="tabular-nums">
                    Showing {filteredEligibleCustomers.length} eligible contacts
                  </span>
                  <button
                    type="button"
                    onClick={selectAllFilteredEligible}
                    className="font-semibold text-green-900 hover:underline"
                  >
                    Select Matching ({filteredEligibleCustomers.length})
                  </button>
                </div>
              )}

              {filteredEligibleCustomers.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-6 text-center text-sm text-slate-500">
                  No eligible customers with active WhatsApp marketing consent found. Update customer
                  consent to <strong>Yes</strong> in the Customer Directory to include them here.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {filteredEligibleCustomers.map((c) => {
                    const checked = selectedCustomerIds.has(c.id);
                    const formatted = formatPhoneWithCountryCode(
                      c.contactNumber,
                      settings.countryCode
                    );
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition-colors ${
                          checked ? 'bg-green-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRecipient(c.id)}
                            className="h-4 w-4 rounded border-slate-300 text-green-900 focus:ring-green-900"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {c.fullName || (
                                <span className="font-normal text-slate-400 italic">
                                  Unnamed Customer
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 font-mono tabular-nums">
                              {formatted.e164 || c.contactNumber}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                          {c.customerCode}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Advertisement Preview + SEND WHATSAPP CAMPAIGN */}
          <div className="xl:col-span-5 space-y-6 xl:sticky xl:top-24">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-lg bg-green-900 text-white flex items-center justify-center">
                    <Store className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {settings.businessName || 'MM Mart'} Ad Preview
                    </h3>
                    <p className="text-xs text-slate-500">WhatsApp Business message preview</p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-green-900 tabular-nums">
                  {selectedRecipientsList.length} recipients
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                {uploadedMedia.length > 0 && (
                  <div className="space-y-2">
                    {uploadedMedia[0].item.kind === 'image' ? (
                      <img
                        src={uploadedMedia[0].previewUrl}
                        alt={uploadedMedia[0].item.name}
                        className="w-full max-h-48 object-cover rounded-lg border border-slate-200"
                      />
                    ) : (
                      <video
                        src={uploadedMedia[0].previewUrl}
                        controls
                        className="w-full max-h-48 rounded-lg border border-slate-200"
                      />
                    )}
                    {uploadedMedia.length > 1 && (
                      <p className="text-xs text-slate-500">
                        + {uploadedMedia.length - 1} more media attachment(s)
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-lg bg-white border border-slate-200 p-3.5 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {previewComposedText}
                </div>
              </div>

              {selectedRecipientsList.length > 0 && (
                <div className="text-xs text-slate-600 space-y-1">
                  <div className="font-semibold text-slate-800">
                    Selected Recipients ({selectedRecipientsList.length}):
                  </div>
                  <div className="max-h-24 overflow-y-auto text-xs text-slate-600 space-y-0.5">
                    {selectedRecipientsList.slice(0, 8).map((c) => (
                      <div key={c.id} className="truncate font-mono tabular-nums">
                        {c.fullName || 'Unnamed Customer'} — {c.contactNumber}
                      </div>
                    ))}
                    {selectedRecipientsList.length > 8 && (
                      <div className="text-slate-400">
                        + {selectedRecipientsList.length - 8} more selected customers
                      </div>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleRequestLaunchCampaign}
                disabled={creatingCampaign}
                className="w-full h-12 px-6 rounded-lg bg-green-900 text-white text-sm font-bold tracking-wide hover:bg-green-800 active:bg-green-950 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>SEND WHATSAPP CAMPAIGN</span>
              </button>

              <p className="text-xs text-slate-500 leading-relaxed">
                {isCloudApiReady
                  ? 'Dispatches automatically through your configured WhatsApp Business Cloud API credentials.'
                  : 'Dispatches through WhatsApp Business App click-to-chat & device share (or configure Cloud API credentials in Business Settings).'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CAMPAIGN HISTORY & REPORTS */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  WhatsApp Business Campaign History
                </h3>
                <p className="text-xs text-slate-500">
                  Track campaign dispatches, open recipient queues, or export .xlsx reports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('create')}
                className="h-9 px-3.5 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Campaign</span>
              </button>
            </div>

            {campaigns.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No campaigns recorded yet. Create a WhatsApp Business campaign to get started.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {campaigns.map((camp) => (
                  <div
                    key={camp.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {camp.campaignCode}
                        </span>
                        <span className="text-base font-bold text-slate-900">{camp.name}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-xs font-semibold capitalize ${
                            camp.status === 'completed' ? 'text-green-900' : 'text-amber-800'
                          }`}
                        >
                          {camp.status.replace('_', ' ')}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-500">
                          {camp.providerMode === 'business_cloud_api'
                            ? 'Business Cloud API'
                            : 'WhatsApp Business App'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2 max-w-2xl">
                        {camp.messageText}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                        <span>Created: {formatDateTime(camp.createdAt)}</span>
                        <span>Selected: {camp.selectedCount}</span>
                        <span>Initiated: {camp.initiatedCount}</span>
                        <span>Opened Chat: {camp.openedCount}</span>
                        <span className="text-green-900 font-semibold">
                          Sent: {camp.handedOffCount}
                        </span>
                        <span className="text-red-700">Failed: {camp.failedCount}</span>
                        <span>
                          Pending: {camp.pendingCount + camp.notProcessedCount}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenQueueForCampaign(camp.id)}
                        className="h-9 px-3.5 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 inline-flex items-center gap-1.5"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {camp.pendingCount > 0 ? 'Process Recipients' : 'View Queue'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportHistoryCampaign(camp)}
                        className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-green-900 hover:text-green-900 inline-flex items-center gap-1.5"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-green-900" aria-hidden="true" />
                        <span>Export Report (.xlsx)</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: WHATSAPP BUSINESS SETTINGS & OPT-OUT SUPPRESSION */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* WhatsApp Business Settings Form */}
          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={handleSaveSettings}
              className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
            >
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  WhatsApp Business Account Configuration
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure your MM Mart WhatsApp Business number (+91 India default) and choose between WhatsApp Business App or Meta WhatsApp Business Cloud API.
                </p>
              </div>

              <div>
                <label
                  htmlFor="wa-business-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Business Display Name
                </label>
                <input
                  id="wa-business-name"
                  type="text"
                  maxLength={120}
                  value={businessNameInput}
                  onChange={(e) => setBusinessNameInput(e.target.value)}
                  placeholder="MM Mart"
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-green-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="wa-country-code"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Country Code
                  </label>
                  <select
                    id="wa-country-code"
                    value={countryCodeInput}
                    onChange={(e) => setCountryCodeInput(e.target.value)}
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                  >
                    <option value="+91">+91 (India)</option>
                    <option value="+1">+1 (US/CA)</option>
                    <option value="+44">+44 (UK)</option>
                    <option value="+971">+971 (UAE)</option>
                    <option value="+65">+65 (SG)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="wa-business-number"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    WhatsApp Business Mobile Number
                  </label>
                  <input
                    id="wa-business-number"
                    type="tel"
                    maxLength={25}
                    value={waNumberInput}
                    onChange={(e) => setWaNumberInput(e.target.value)}
                    placeholder="e.g., 9876543210"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-mono tabular-nums text-slate-900 focus:border-green-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="text-xs text-slate-600">
                Formatted Business Number:{' '}
                <span className="font-mono font-semibold text-green-900 tabular-nums">
                  {settingsPreviewFormatted || '—'}
                </span>
              </div>

              {/* Dispatch Mode Selector */}
              <div className="pt-2 space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  WhatsApp Business Dispatch Mode
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setProviderModeInput('business_app_click_to_chat')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      providerModeInput === 'business_app_click_to_chat'
                        ? 'border-green-900 bg-green-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">WhatsApp Business App</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Direct click-to-chat & device media share without API tokens.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProviderModeInput('business_cloud_api')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      providerModeInput === 'business_cloud_api'
                        ? 'border-green-900 bg-green-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">
                      WhatsApp Business Cloud API
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Automated Meta Graph API dispatch using Phone Number ID & token.
                    </div>
                  </button>
                </div>
              </div>

              {providerModeInput === 'business_cloud_api' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-900">
                    Meta WhatsApp Business Cloud API Credentials
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="wa-phone-id"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Business Phone Number ID <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="wa-phone-id"
                        type="text"
                        value={phoneNumberIdInput}
                        onChange={(e) => setPhoneNumberIdInput(e.target.value)}
                        placeholder="e.g., 104258912345678"
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="wa-waba-id"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        WhatsApp Business Account ID
                      </label>
                      <input
                        id="wa-waba-id"
                        type="text"
                        value={wabaIdInput}
                        onChange={(e) => setWabaIdInput(e.target.value)}
                        placeholder="Optional WABA ID"
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="wa-template-name"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Approved Template Name <span className="text-slate-400">(Optional)</span>
                      </label>
                      <input
                        id="wa-template-name"
                        type="text"
                        value={templateNameInput}
                        onChange={(e) => setTemplateNameInput(e.target.value)}
                        placeholder="Leave blank to send promotional text"
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="wa-template-lang"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Template Language Code
                      </label>
                      <input
                        id="wa-template-lang"
                        type="text"
                        value={templateLangInput}
                        onChange={(e) => setTemplateLangInput(e.target.value)}
                        placeholder="en_US"
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="wa-access-token"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Permanent Access Token <span className="text-red-600">*</span>
                      </label>
                      {settings.hasAccessToken && !settings.usesEnvCredentials && (
                        <button
                          type="button"
                          onClick={handleClearAccessToken}
                          className="text-xs font-semibold text-red-700 hover:underline"
                        >
                          Clear Saved Token ({settings.accessTokenPreview})
                        </button>
                      )}
                    </div>
                    <input
                      id="wa-access-token"
                      type="password"
                      autoComplete="off"
                      value={accessTokenInput}
                      onChange={(e) => setAccessTokenInput(e.target.value)}
                      placeholder={
                        settings.usesEnvCredentials
                          ? 'Configured via server WHATSAPP_BUSINESS_ACCESS_TOKEN'
                          : settings.hasAccessToken
                            ? `Saved (${settings.accessTokenPreview}) — leave blank to keep current`
                            : 'Paste Meta WhatsApp Business Cloud API token'
                      }
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-slate-900 focus:border-green-900 focus:outline-none"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      Stored securely on the server and never sent back to the browser.
                    </p>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={savingSettings}
                className="h-10 px-5 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800 disabled:opacity-60"
              >
                {savingSettings ? 'Saving...' : 'Save WhatsApp Business Settings'}
              </button>
            </form>

            {/* Activity Logs */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <h3 className="text-base font-bold text-slate-900">Recent Marketing & Security Logs</h3>
              {activityLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No activity recorded yet.</p>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {activityLogs.map((log) => (
                    <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="text-slate-800 font-medium">{log.summary}</div>
                      <div className="text-slate-400 font-mono tabular-nums">
                        {log.actorEmail} · {formatDateTime(log.createdAt)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Customer Opt-Out & Suppression List Management */}
          <div className="lg:col-span-6 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Customer Opt-Out Management
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Mark any customer who asks to stop marketing messages as opted out. They are saved
                  with an opt-out date and excluded from all campaigns.
                </p>
              </div>

              <div className="relative">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={optOutSearch}
                  onChange={(e) => setOptOutSearch(e.target.value)}
                  placeholder="Find subscribed customer by name or number to opt out..."
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-green-900 focus:outline-none"
                />
              </div>

              {consentedActiveCustomersForOptOut.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No matching subscribed customers found.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {consentedActiveCustomersForOptOut.map((c) => (
                    <div
                      key={c.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {c.fullName || 'Unnamed Customer'}
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums">
                          {c.contactNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await onUpdateCustomerPreferences(c, {
                            whatsappConsent: 'no',
                            reason: 'Customer requested marketing opt-out',
                          });
                          await refreshDashboard();
                        }}
                        className="h-8 px-3 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-800 hover:bg-amber-50 inline-flex items-center gap-1.5 shrink-0"
                      >
                        <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Opt Out</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">Suppression List</h3>
                <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                  {suppressionList.length} excluded
                </span>
              </div>
              {suppressionList.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No mobile numbers are currently suppressed.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {suppressionList.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {entry.customerName || 'Unnamed Customer'}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {entry.contactNumber} · Opted out {formatDateTime(entry.optedOutAt)}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-red-700 shrink-0">
                        Excluded from campaigns
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog Before Creating & Launching Campaign */}
      {confirmLaunchOpen && (
        <ModalBackdrop
          title="Confirm WhatsApp Business Campaign"
          subtitle="Verify recipient count and dispatch mode before sending."
          onClose={() => setConfirmLaunchOpen(false)}
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-2 text-sm">
              <div className="font-semibold text-slate-900">{campaignName}</div>
              <div className="text-xs text-slate-600">
                Selected Eligible Recipients:{' '}
                <strong className="font-mono tabular-nums">
                  {selectedRecipientsList.length}
                </strong>
              </div>
              <div className="text-xs text-slate-600 flex items-start gap-2 pt-1">
                <AlertCircle className="h-4 w-4 text-green-900 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {isCloudApiReady
                    ? 'Messages will be dispatched automatically through your WhatsApp Business Cloud API integration.'
                    : 'Recipients will open in your WhatsApp Business queue for click-to-chat and media sharing.'}
                </span>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
              <button
                type="button"
                disabled={creatingCampaign}
                onClick={() => setConfirmLaunchOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingCampaign}
                onClick={handleConfirmCreateAndLaunch}
                className="h-10 px-5 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>
                  {creatingCampaign
                    ? isCloudApiReady
                      ? 'Sending via Business API...'
                      : 'Preparing Queue...'
                    : isCloudApiReady
                      ? 'Confirm & Send via Business API'
                      : 'Confirm & Open Queue'}
                </span>
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* Recipient Queue & Dispatch Modal */}
      <WhatsAppCampaignQueueModal
        isOpen={queueOpen}
        authToken={authToken}
        campaign={activeCampaign}
        recipients={activeRecipients}
        settings={settings}
        onClose={() => setQueueOpen(false)}
        onUpdateRecipient={handleUpdateRecipient}
        onDispatchBusinessApi={handleDispatchBusinessApi}
        onCompleteCampaign={handleCompleteCampaign}
        onToast={onToast}
      />
    </div>
  );
}
