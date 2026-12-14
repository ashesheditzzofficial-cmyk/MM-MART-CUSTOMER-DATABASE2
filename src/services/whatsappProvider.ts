import type { WhatsAppProviderMode } from '../types';

export interface FormattedWhatsAppNumber {
  e164: string;
  waDigits: string;
  countryCode: string;
}

export function normalizeCountryCode(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '+91';
  return `+${digits.slice(0, 4)}`;
}

export function formatPhoneWithCountryCode(
  rawPhone: string,
  defaultCountryCode = '+91'
): FormattedWhatsAppNumber {
  const cleanCountry = normalizeCountryCode(defaultCountryCode);
  const countryDigits = cleanCountry.replace(/\D/g, '');
  const trimmed = rawPhone.trim();
  const rawDigits = trimmed.replace(/\D/g, '').replace(/^0+/, '');

  if (!rawDigits) {
    return {
      e164: '',
      waDigits: '',
      countryCode: cleanCountry,
    };
  }

  let waDigits = rawDigits;
  if (trimmed.startsWith('+')) {
    waDigits = rawDigits;
  } else if (rawDigits.length <= 10) {
    waDigits = `${countryDigits}${rawDigits}`;
  }

  return {
    e164: `+${waDigits}`,
    waDigits,
    countryCode: cleanCountry,
  };
}

export function isValidHttpUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function composeCampaignMessage(params: {
  messageText: string;
  offerDetails?: string;
  websiteLink?: string;
  customerName?: string;
  businessName?: string;
}): string {
  const parts: string[] = [];
  const greetingName = params.customerName?.trim();
  if (greetingName) {
    parts.push(`Hello ${greetingName},`);
  }

  if (params.messageText.trim()) {
    parts.push(params.messageText.trim());
  }

  if (params.offerDetails?.trim()) {
    parts.push(`Offer: ${params.offerDetails.trim()}`);
  }

  if (params.websiteLink?.trim() && isValidHttpUrl(params.websiteLink)) {
    parts.push(`Link: ${params.websiteLink.trim()}`);
  }

  parts.push(`— ${params.businessName?.trim() || 'MM Mart'}`);
  return parts.join('\n\n');
}

export interface WhatsAppDispatchCapabilities {
  mode: WhatsAppProviderMode;
  displayName: string;
  supportsAutomatedBulkSend: boolean;
  supportsDeliveryReceipts: boolean;
  requiresBusinessCredentials: boolean;
}

export interface WhatsAppBusinessProvider {
  readonly capabilities: WhatsAppDispatchCapabilities;
  buildClickToChatUrl(recipientPhone: string, message: string, defaultCountryCode?: string): string;
  canShareFilesNatively(files: File[]): boolean;
  shareFilesNatively(params: {
    files: File[];
    title: string;
    text: string;
  }): Promise<{ shared: boolean; reason?: string }>;
}

class BusinessAppClickToChatProvider implements WhatsAppBusinessProvider {
  readonly capabilities: WhatsAppDispatchCapabilities = {
    mode: 'business_app_click_to_chat',
    displayName: 'WhatsApp Business App (Click-to-Chat & Device Share)',
    supportsAutomatedBulkSend: false,
    supportsDeliveryReceipts: false,
    requiresBusinessCredentials: false,
  };

  buildClickToChatUrl(
    recipientPhone: string,
    message: string,
    defaultCountryCode = '+91'
  ): string {
    const formatted = formatPhoneWithCountryCode(recipientPhone, defaultCountryCode);
    if (!formatted.waDigits) {
      throw new Error('Invalid recipient mobile number.');
    }
    const encoded = encodeURIComponent(message);
    return `https://wa.me/${formatted.waDigits}?text=${encoded}`;
  }

  canShareFilesNatively(files: File[]): boolean {
    if (files.length === 0) return false;
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    if (typeof navigator.canShare === 'function') {
      try {
        return navigator.canShare({ files });
      } catch {
        return false;
      }
    }
    return false;
  }

  async shareFilesNatively(params: {
    files: File[];
    title: string;
    text: string;
  }): Promise<{ shared: boolean; reason?: string }> {
    if (!this.canShareFilesNatively(params.files)) {
      return {
        shared: false,
        reason:
          'Native file sharing is not supported on this browser/device. Download the media file below to attach it directly in WhatsApp Business.',
      };
    }

    try {
      await navigator.share({
        files: params.files,
        title: params.title,
        text: params.text,
      });
      return { shared: true };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { shared: false, reason: 'Sharing was cancelled before completion.' };
      }
      return {
        shared: false,
        reason:
          err instanceof Error
            ? err.message
            : 'Unable to invoke device sharing for this media.',
      };
    }
  }
}

class BusinessCloudApiProvider implements WhatsAppBusinessProvider {
  readonly capabilities: WhatsAppDispatchCapabilities = {
    mode: 'business_cloud_api',
    displayName: 'WhatsApp Business Cloud API (Meta Automated Dispatch)',
    supportsAutomatedBulkSend: true,
    supportsDeliveryReceipts: true,
    requiresBusinessCredentials: true,
  };

  buildClickToChatUrl(
    recipientPhone: string,
    message: string,
    defaultCountryCode = '+91'
  ): string {
    return new BusinessAppClickToChatProvider().buildClickToChatUrl(
      recipientPhone,
      message,
      defaultCountryCode
    );
  }

  canShareFilesNatively(files: File[]): boolean {
    return new BusinessAppClickToChatProvider().canShareFilesNatively(files);
  }

  async shareFilesNatively(params: {
    files: File[];
    title: string;
    text: string;
  }): Promise<{ shared: boolean; reason?: string }> {
    return new BusinessAppClickToChatProvider().shareFilesNatively(params);
  }
}

export function getWhatsAppProvider(
  mode: WhatsAppProviderMode | 'personal_click_to_chat' = 'business_app_click_to_chat'
): WhatsAppBusinessProvider {
  if (mode === 'business_cloud_api') {
    return new BusinessCloudApiProvider();
  }
  return new BusinessAppClickToChatProvider();
}
