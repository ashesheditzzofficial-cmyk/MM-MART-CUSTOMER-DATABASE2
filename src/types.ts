export type ConsentStatus = 'yes' | 'no';

export type CustomerFilterMode = 'all' | 'consent_yes' | 'consent_no';

export interface Customer {
  id: number;
  customerCode: string;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  whatsappConsent: ConsentStatus;
  marketingConsentDate: string | null;
  marketingOptOutDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStats {
  total: number;
  addedToday: number;
  recent7Days: number;
  withName: number;
  withConsent: number;
  eligibleContacts: number;
}

export interface CustomerFormPayload {
  fullName: string;
  contactNumber: string;
  whatsappConsent?: ConsentStatus;
}

export type WhatsAppProviderMode = 'business_app_click_to_chat' | 'business_cloud_api';

export interface WhatsAppMarketingSettings {
  businessWhatsAppNumber: string;
  countryCode: string;
  formattedWhatsAppNumber: string;
  providerMode: WhatsAppProviderMode;
  businessName: string;
  phoneNumberId: string;
  wabaId: string;
  defaultTemplateName: string;
  defaultTemplateLanguage: string;
  hasAccessToken: boolean;
  accessTokenPreview: string;
  usesEnvCredentials: boolean;
  updatedAt: string;
}

export interface CampaignMediaItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video';
  url?: string;
}

export type CampaignRecipientStatus =
  | 'pending'
  | 'opened'
  | 'handed_off'
  | 'failed'
  | 'not_processed';

export type CampaignDeliveryStatus =
  | 'manual_business_app'
  | 'unavailable_personal_whatsapp'
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

export interface CampaignRecipient {
  id: number;
  campaignId: number;
  customerId: number;
  customerName: string;
  contactNumber: string;
  normalizedPhone: string;
  status: CampaignRecipientStatus;
  deliveryStatus: CampaignDeliveryStatus;
  notes: string;
  initiatedAt: string | null;
  updatedAt: string;
}

export type CampaignStatus = 'draft' | 'in_progress' | 'completed' | 'cancelled';

export interface MarketingCampaign {
  id: number;
  campaignCode: string;
  name: string;
  messageText: string;
  offerDetails: string;
  websiteLink: string;
  mediaItems: CampaignMediaItem[];
  senderWhatsApp: string;
  providerMode: WhatsAppProviderMode;
  selectedCount: number;
  initiatedCount: number;
  openedCount: number;
  handedOffCount: number;
  failedCount: number;
  pendingCount: number;
  notProcessedCount: number;
  status: CampaignStatus;
  createdAt: string;
  updatedAt: string;
  recipients?: CampaignRecipient[];
}

export interface SuppressionEntry {
  id: number;
  customerId: number | null;
  customerName: string;
  contactNumber: string;
  normalizedPhone: string;
  reason: string;
  optedOutAt: string;
}

export interface ActivityLogEntry {
  id: number;
  actorEmail: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface MarketingDashboardSummary {
  totalCustomers: number;
  consentedCustomers: number;
  eligibleContacts: number;
  totalCampaigns: number;
  messagesInitiated: number;
  successfulHandoffs: number;
  failedAttempts: number;
  pendingMessages: number;
}

export interface AdminProfile {
  name: string;
  email: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  usesEnvPasscode: boolean;
}

export interface AuthSuccessResponse {
  token: string;
  admin: AdminProfile;
}
