import type {
  CampaignDeliveryStatus,
  CampaignRecipient,
  CampaignRecipientStatus,
  Customer,
  MarketingCampaign,
} from '../types';

export type ExportScope = 'all' | 'filtered';

export function formatDateTime(isoOrSqliteDate: string | null | undefined): string {
  if (!isoOrSqliteDate) return '—';
  const normalized = isoOrSqliteDate.includes('T')
    ? isoOrSqliteDate
    : isoOrSqliteDate.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    return isoOrSqliteDate;
  }
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function sanitizeSpreadsheetCell(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function formatRecipientStatusLabel(status: CampaignRecipientStatus): string {
  switch (status) {
    case 'opened':
      return 'Opened WhatsApp Business Chat';
    case 'handed_off':
      return 'Sent via WhatsApp Business';
    case 'failed':
      return 'Failed';
    case 'not_processed':
      return 'Not Processed';
    case 'pending':
    default:
      return 'Pending';
  }
}

export function formatDeliveryStatusLabel(status: CampaignDeliveryStatus): string {
  switch (status) {
    case 'manual_business_app':
    case 'unavailable_personal_whatsapp':
      return 'Manual WhatsApp Business App Share';
    case 'queued':
      return 'Queued (Business API)';
    case 'sent':
      return 'Sent (Business API)';
    case 'delivered':
      return 'Delivered (Business API)';
    case 'read':
      return 'Read (Business API)';
    case 'failed':
      return 'Failed';
    default:
      return 'Manual WhatsApp Business App Share';
  }
}

export async function exportCustomersToExcel(
  customers: Customer[],
  scope: ExportScope
): Promise<string> {
  const XLSX = await import('xlsx');

  const rows = customers.map((customer, index) => ({
    'S.No': index + 1,
    'Customer ID': sanitizeSpreadsheetCell(customer.customerCode),
    'Customer Name': sanitizeSpreadsheetCell(customer.fullName || '—'),
    'Contact Number': sanitizeSpreadsheetCell(customer.contactNumber),
    'WhatsApp Consent': customer.whatsappConsent === 'yes' ? 'Yes' : 'No',
    'Marketing Consent Date': formatDateTime(customer.marketingConsentDate),
    'Marketing Opt-Out Date': formatDateTime(customer.marketingOptOutDate),
    'Registration Date': formatDateTime(customer.createdAt),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 14 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'MM Mart Customers');

  const today = new Date().toISOString().slice(0, 10);
  const scopeLabel = scope === 'filtered' ? 'Filtered_Customers' : 'All_Customers';
  const filename = `MM_Mart_${scopeLabel}_${today}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return filename;
}

export async function exportCampaignReportToExcel(
  campaign: MarketingCampaign,
  recipients: CampaignRecipient[]
): Promise<string> {
  const XLSX = await import('xlsx');

  const summaryRows = [
    { Field: 'Campaign Code', Value: sanitizeSpreadsheetCell(campaign.campaignCode) },
    { Field: 'Campaign Name', Value: sanitizeSpreadsheetCell(campaign.name) },
    { Field: 'Created Date', Value: formatDateTime(campaign.createdAt) },
    { Field: 'Campaign Status', Value: campaign.status.replace('_', ' ').toUpperCase() },
    {
      Field: 'Business WhatsApp Number',
      Value: sanitizeSpreadsheetCell(campaign.senderWhatsApp || 'Not configured'),
    },
    {
      Field: 'Messaging Mode',
      Value:
        campaign.providerMode === 'business_cloud_api'
          ? 'WhatsApp Business Cloud API (Automated Dispatch)'
          : 'WhatsApp Business App (Click-to-Chat & Device Share)',
    },
    { Field: 'Selected Recipients', Value: String(campaign.selectedCount) },
    { Field: 'Messages Initiated / Dispatched', Value: String(campaign.initiatedCount) },
    { Field: 'Opened Business Chat Only', Value: String(campaign.openedCount) },
    { Field: 'Sent / Handed Off', Value: String(campaign.handedOffCount) },
    { Field: 'Failed Attempts', Value: String(campaign.failedCount) },
    {
      Field: 'Pending / Not Processed',
      Value: String(campaign.pendingCount + campaign.notProcessedCount),
    },
    {
      Field: 'Delivery Tracking Note',
      Value:
        campaign.providerMode === 'business_cloud_api'
          ? 'Dispatched through WhatsApp Business Cloud API.'
          : 'Dispatched manually via WhatsApp Business App click-to-chat.',
    },
    { Field: 'Promotional Message', Value: sanitizeSpreadsheetCell(campaign.messageText) },
    { Field: 'Offer Details', Value: sanitizeSpreadsheetCell(campaign.offerDetails || '—') },
    { Field: 'Website Link', Value: sanitizeSpreadsheetCell(campaign.websiteLink || '—') },
  ];

  const recipientRows = recipients.map((rec, index) => ({
    'S.No': index + 1,
    'Customer Name': sanitizeSpreadsheetCell(rec.customerName || 'Unnamed Customer'),
    'Contact Number': sanitizeSpreadsheetCell(rec.contactNumber),
    'Campaign Status': formatRecipientStatusLabel(rec.status),
    'Delivery Status': formatDeliveryStatusLabel(rec.deliveryStatus),
    'Initiated At': formatDateTime(rec.initiatedAt),
    'Last Updated': formatDateTime(rec.updatedAt),
    Notes: sanitizeSpreadsheetCell(rec.notes || '—'),
  }));

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 42 }, { wch: 64 }];

  const recipientsSheet = XLSX.utils.json_to_sheet(
    recipientRows.length > 0
      ? recipientRows
      : [
          {
            'S.No': 1,
            'Customer Name': 'No recipients recorded',
            'Contact Number': '—',
            'Campaign Status': '—',
            'Delivery Status': '—',
            'Initiated At': '—',
            'Last Updated': '—',
            Notes: '—',
          },
        ]
  );
  recipientsSheet['!cols'] = [
    { wch: 7 },
    { wch: 26 },
    { wch: 18 },
    { wch: 32 },
    { wch: 34 },
    { wch: 22 },
    { wch: 22 },
    { wch: 30 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Campaign Summary');
  XLSX.utils.book_append_sheet(workbook, recipientsSheet, 'Recipient Report');

  const safeCode = campaign.campaignCode.replace(/[^a-zA-Z0-9_-]/g, '');
  const today = new Date().toISOString().slice(0, 10);
  const filename = `MM_Mart_Campaign_${safeCode}_${today}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return filename;
}
