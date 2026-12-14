import type { Customer } from '../types';

export type ExportScope = 'all' | 'above_18' | 'below_18' | 'filtered';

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

export function formatAgeCategoryLabel(ageCategory: Customer['ageCategory']): string {
  return ageCategory === 'above_18' ? 'Above 18 Years' : 'Below 18 Years';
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
    'Customer Full Name': sanitizeSpreadsheetCell(customer.fullName),
    'Contact Number': sanitizeSpreadsheetCell(customer.contactNumber),
    'Complete Address': sanitizeSpreadsheetCell(customer.address),
    'Age Category': formatAgeCategoryLabel(customer.ageCategory),
    'Registration Date': formatDateTime(customer.createdAt),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 14 },
    { wch: 28 },
    { wch: 18 },
    { wch: 44 },
    { wch: 18 },
    { wch: 22 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'MM Mart Customers');

  const today = new Date().toISOString().slice(0, 10);
  const scopeLabelMap: Record<ExportScope, string> = {
    all: 'All_Customers',
    above_18: 'Above_18_Customers',
    below_18: 'Below_18_Customers',
    filtered: 'Filtered_Customers',
  };
  const filename = `MM_Mart_${scopeLabelMap[scope]}_${today}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return filename;
}
