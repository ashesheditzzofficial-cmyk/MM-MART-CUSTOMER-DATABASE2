import type { Customer } from '../types';

export type ExportScope = 'all' | 'filtered';

export function formatDateTime(isoOrSqliteDate: string): string {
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
    'Registration Date': formatDateTime(customer.createdAt),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 14 },
    { wch: 28 },
    { wch: 20 },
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
