import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MessageSquare,
  Pencil,
  Phone,
  ShieldOff,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { ConsentStatus, Customer, CustomerFormPayload } from '../types';
import { formatDateTime, type ExportScope } from '../utils/excelExport';
import { CustomerForm } from './CustomerForm';

interface ModalBackdropProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function ModalBackdrop({
  title,
  subtitle,
  onClose,
  children,
  maxWidthClass = 'max-w-xl',
}: ModalBackdropProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
    >
      <div
        className={`w-full ${maxWidthClass} rounded-xl border border-slate-200 bg-white shadow-xl my-auto max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 shrink-0">
          <div>
            <h2 id="modal-heading" className="text-lg font-bold text-slate-900">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

interface CustomerFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  customer?: Customer | null;
  existingPhones: Array<{ id: number; normalizedPhone: string; fullName: string }>;
  onClose: () => void;
  onSubmit: (payload: CustomerFormPayload) => Promise<void>;
  onBatchSubmit: (payloads: CustomerFormPayload[]) => Promise<void>;
}

export function CustomerFormModal({
  isOpen,
  mode,
  customer,
  existingPhones,
  onClose,
  onSubmit,
  onBatchSubmit,
}: CustomerFormModalProps) {
  if (!isOpen) return null;

  return (
    <ModalBackdrop
      title={mode === 'create' ? 'Register Customer(s)' : 'Edit Customer Information'}
      subtitle={
        mode === 'create'
          ? 'Add one or multiple customers at once to the MM Mart database.'
          : `Updating record ${customer?.customerCode ?? ''}`
      }
      onClose={onClose}
      maxWidthClass={mode === 'create' ? 'max-w-3xl' : 'max-w-xl'}
    >
      <CustomerForm
        mode={mode}
        initialCustomer={customer}
        existingPhones={existingPhones}
        onSubmit={onSubmit}
        onBatchSubmit={onBatchSubmit}
        onCancel={onClose}
      />
    </ModalBackdrop>
  );
}

interface CustomerDetailModalProps {
  customer: Customer | null;
  onClose: () => void;
  onEdit: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
  onUpdatePreferences?: (
    customer: Customer,
    patch: { whatsappConsent?: ConsentStatus; reason?: string }
  ) => Promise<void>;
}

export function CustomerDetailModal({
  customer,
  onClose,
  onEdit,
  onDelete,
  onUpdatePreferences,
}: CustomerDetailModalProps) {
  const [updatingPref, setUpdatingPref] = useState(false);

  if (!customer) return null;

  async function handlePrefChange(patch: {
    whatsappConsent?: ConsentStatus;
    reason?: string;
  }) {
    if (!onUpdatePreferences || !customer) return;
    setUpdatingPref(true);
    try {
      await onUpdatePreferences(customer, patch);
    } finally {
      setUpdatingPref(false);
    }
  }

  return (
    <ModalBackdrop
      title="Customer Record Details"
      subtitle={`Customer ID · ${customer.customerCode}`}
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-11 w-11 rounded-lg bg-green-900/10 text-green-900 flex items-center justify-center shrink-0">
              <User className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-slate-900 truncate">
                {customer.fullName || (
                  <span className="font-medium text-slate-500">Unnamed Customer</span>
                )}
              </h3>
              <p className="text-xs font-medium text-slate-500">
                Registered MM Mart customer
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums shrink-0">
            {customer.customerCode}
          </span>
        </div>

        <dl className="space-y-4 text-sm">
          <div className="flex items-start gap-3">
            <Phone className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <dt className="text-xs font-medium text-slate-500">Contact Number</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                {customer.contactNumber}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <MessageSquare className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
              <div>
                <dt className="text-xs font-medium text-slate-500">WhatsApp Marketing Consent</dt>
                <dd
                  className={`mt-0.5 text-xs font-semibold ${
                    customer.whatsappConsent === 'yes' ? 'text-green-900' : 'text-red-700'
                  }`}
                >
                  {customer.whatsappConsent === 'yes' ? 'Yes (Subscribed)' : 'No (Opted Out)'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Marketing Consent Date</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800 tabular-nums">
                  {formatDateTime(customer.marketingConsentDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Marketing Opt-Out Date</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800 tabular-nums">
                  {formatDateTime(customer.marketingOptOutDate)}
                </dd>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Calendar className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
              <div>
                <dt className="text-xs font-medium text-slate-500">Registration Date</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800 tabular-nums">
                  {formatDateTime(customer.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Last Updated</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800 tabular-nums">
                  {formatDateTime(customer.updatedAt)}
                </dd>
              </div>
            </div>
          </div>
        </dl>

        {onUpdatePreferences && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-800">
              WhatsApp Marketing Consent
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {customer.whatsappConsent === 'yes' ? (
                <button
                  type="button"
                  disabled={updatingPref}
                  onClick={() =>
                    handlePrefChange({
                      whatsappConsent: 'no',
                      reason: 'Marked opt-out by administrator',
                    })
                  }
                  className="h-9 px-3 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-800 hover:bg-amber-50 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mark Opt-Out (No)</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={updatingPref}
                  onClick={() => handlePrefChange({ whatsappConsent: 'yes' })}
                  className="h-9 px-3 rounded-lg border border-green-900 bg-white text-xs font-semibold text-green-900 hover:bg-green-50 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Record Marketing Consent (Yes)</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => onDelete(customer)}
            className="h-10 px-4 rounded-lg border border-red-200 bg-white text-sm font-semibold text-red-700 hover:bg-red-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Delete Customer</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => onEdit(customer)}
              className="h-10 px-4 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>Edit Details</span>
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

interface DeleteConfirmModalProps {
  customer: Customer | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteConfirmModal({
  customer,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  if (!customer) return null;

  return (
    <ModalBackdrop
      title="Confirm Customer Deletion"
      onClose={onCancel}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3.5 rounded-lg border border-red-200 bg-red-50/70 p-4">
          <AlertTriangle className="h-5 w-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm text-red-900">
            <p className="font-semibold">This action permanently removes the customer record.</p>
            <p className="mt-1 text-red-800">
              You are about to delete{' '}
              {customer.fullName ? (
                <span className="font-semibold">{customer.fullName}</span>
              ) : (
                'this unnamed customer'
              )}{' '}
              (<span className="font-mono tabular-nums">{customer.contactNumber}</span>).
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="h-10 px-5 rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{deleting ? 'Deleting...' : 'Delete Record'}</span>
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

interface ExportExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalCount: number;
  filteredCount: number;
  hasActiveFilter: boolean;
  onExport: (scope: ExportScope) => void;
}

export function ExportExcelModal({
  isOpen,
  onClose,
  totalCount,
  filteredCount,
  hasActiveFilter,
  onExport,
}: ExportExcelModalProps) {
  if (!isOpen) return null;

  const options: Array<{
    scope: ExportScope;
    title: string;
    description: string;
    count: number;
    disabled: boolean;
  }> = [
    {
      scope: 'all',
      title: 'All Registered Customers',
      description: 'Complete MM Mart customer database',
      count: totalCount,
      disabled: totalCount === 0,
    },
    {
      scope: 'filtered',
      title: hasActiveFilter ? 'Current Search & Filtered Results' : 'Current Table View',
      description: hasActiveFilter
        ? 'Exports only the records matching your active search or consent filter'
        : 'Exports the currently displayed table rows',
      count: filteredCount,
      disabled: filteredCount === 0,
    },
  ];

  return (
    <ModalBackdrop
      title="Export Customers to Excel (.xlsx)"
      subtitle="Select which customer records to download as an Excel spreadsheet."
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3">
        {options.map((opt) => (
          <button
            key={opt.scope}
            type="button"
            disabled={opt.disabled}
            onClick={() => onExport(opt.scope)}
            className="w-full text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-green-900 hover:bg-green-50/40 transition-colors flex items-center justify-between gap-4 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-green-900/10 text-green-900 flex items-center justify-center shrink-0 mt-0.5">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">{opt.title}</div>
                <p className="mt-0.5 text-xs text-slate-500">{opt.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                {opt.count} {opt.count === 1 ? 'record' : 'records'}
              </span>
              <span className="h-8 w-8 rounded-lg bg-green-900 text-white flex items-center justify-center">
                <Download className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </button>
        ))}

        <p className="pt-2 text-xs text-slate-500">
          Includes Customer ID, Customer Name, Contact Number, WhatsApp Consent, Consent/Opt-Out Dates, and Registration Date.
        </p>
      </div>
    </ModalBackdrop>
  );
}
