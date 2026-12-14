import { useEffect, useState, type FormEvent } from 'react';
import { ClipboardPaste, Plus, Trash2, UserPlus } from 'lucide-react';
import type { ConsentStatus, Customer, CustomerFormPayload } from '../types';

interface CustomerFormProps {
  mode: 'create' | 'edit';
  initialCustomer?: Customer | null;
  existingPhones?: Array<{ id: number; normalizedPhone: string; fullName: string }>;
  onSubmit?: (payload: CustomerFormPayload) => Promise<void>;
  onBatchSubmit?: (payloads: CustomerFormPayload[]) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

interface DraftCustomerRow {
  key: string;
  fullName: string;
  contactNumber: string;
  whatsappConsent: ConsentStatus;
}

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function makeEmptyRow(): DraftCustomerRow {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fullName: '',
    contactNumber: '',
    whatsappConsent: 'yes',
  };
}

export function CustomerForm({
  mode,
  initialCustomer,
  existingPhones = [],
  onSubmit,
  onBatchSubmit,
  onCancel,
  submitLabel,
}: CustomerFormProps) {
  const [rows, setRows] = useState<DraftCustomerRow[]>(() =>
    initialCustomer
      ? [
          {
            key: 'edit-row',
            fullName: initialCustomer.fullName ?? '',
            contactNumber: initialCustomer.contactNumber ?? '',
            whatsappConsent: initialCustomer.whatsappConsent ?? 'no',
          },
        ]
      : [makeEmptyRow()]
  );

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode === 'edit' && initialCustomer) {
      setRows([
        {
          key: `edit-${initialCustomer.id}`,
          fullName: initialCustomer.fullName ?? '',
          contactNumber: initialCustomer.contactNumber ?? '',
          whatsappConsent: initialCustomer.whatsappConsent ?? 'no',
        },
      ]);
    } else if (mode === 'create') {
      setRows([makeEmptyRow()]);
    }
    setShowPasteBox(false);
    setPasteText('');
    setError(null);
  }, [initialCustomer, mode]);

  function updateRow(key: string, patch: Partial<DraftCustomerRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRows(count: number) {
    setRows((prev) => {
      if (prev.length + count > 100) {
        setError('You can add up to 100 customers in one batch.');
        return prev;
      }
      const next = [...prev];
      for (let i = 0; i < count; i += 1) {
        next.push(makeEmptyRow());
      }
      return next;
    });
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
  }

  function applyQuickPaste() {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError('Paste at least one line containing a mobile number.');
      return;
    }

    const parsed: DraftCustomerRow[] = [];
    for (const line of lines.slice(0, 100)) {
      const parts = line.split(/[,\t|]/).map((p) => p.trim());
      if (parts.length >= 2) {
        const firstDigits = normalizeDigits(parts[0]);
        const secondDigits = normalizeDigits(parts[1]);
        if (firstDigits.length >= 7 && secondDigits.length < 7) {
          parsed.push({
            ...makeEmptyRow(),
            contactNumber: parts[0],
            fullName: parts[1],
          });
        } else {
          parsed.push({
            ...makeEmptyRow(),
            fullName: parts[0],
            contactNumber: parts[1],
          });
        }
      } else {
        parsed.push({
          ...makeEmptyRow(),
          contactNumber: parts[0],
        });
      }
    }

    setRows((prev) => {
      const hasOnlySingleEmpty =
        prev.length === 1 &&
        !prev[0].contactNumber.trim() &&
        !prev[0].fullName.trim();
      const base = hasOnlySingleEmpty ? [] : prev;
      return [...base, ...parsed].slice(0, 100);
    });
    setPasteText('');
    setShowPasteBox(false);
    setError(null);
  }

  function setAllRowsConsent(consent: ConsentStatus) {
    setRows((prev) => prev.map((r) => ({ ...r, whatsappConsent: consent })));
  }

  function getRowDuplicateInfo(row: DraftCustomerRow, rowIndex: number): string | null {
    const normalized = normalizeDigits(row.contactNumber);
    if (normalized.length < 7) return null;

    const existing = existingPhones.find(
      (entry) =>
        entry.normalizedPhone === normalized &&
        entry.id !== initialCustomer?.id
    );
    if (existing) {
      return `Already registered${existing.fullName ? ` to ${existing.fullName}` : ''}.`;
    }

    const batchDupIndex = rows.findIndex(
      (other, idx) =>
        idx !== rowIndex && normalizeDigits(other.contactNumber) === normalized
    );
    if (batchDupIndex !== -1) {
      return `Duplicate of Row #${batchDupIndex + 1} in this batch.`;
    }
    return null;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const payloads: CustomerFormPayload[] = [];
    const seenBatch = new Set<string>();

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const prefix = rows.length > 1 ? `Row ${i + 1}: ` : '';
      const trimmedName = row.fullName.trim().replace(/\s+/g, ' ');
      const trimmedPhone = row.contactNumber.trim();

      if (trimmedName.length > 120) {
        setError(`${prefix}Customer Full Name cannot exceed 120 characters.`);
        return;
      }
      if (!trimmedPhone || !/^[+\d\s()-]+$/.test(trimmedPhone)) {
        setError(
          `${prefix}Contact Number is required and can only contain digits, spaces, +, hyphens, or parentheses.`
        );
        return;
      }
      const digits = normalizeDigits(trimmedPhone);
      if (digits.length < 7 || digits.length > 15) {
        setError(`${prefix}Contact Number must contain between 7 and 15 digits.`);
        return;
      }

      if (seenBatch.has(digits)) {
        setError(`${prefix}Duplicate mobile number ${trimmedPhone} appears twice in this form.`);
        return;
      }
      seenBatch.add(digits);

      const dbDup = existingPhones.find(
        (entry) =>
          entry.normalizedPhone === digits && entry.id !== initialCustomer?.id
      );
      if (dbDup) {
        setError(
          `${prefix}Duplicate mobile number: ${trimmedPhone} is already registered${
            dbDup.fullName ? ` to ${dbDup.fullName}` : ''
          }.`
        );
        return;
      }

      payloads.push({
        fullName: trimmedName,
        contactNumber: trimmedPhone,
        whatsappConsent: row.whatsappConsent,
      });
    }

    setSubmitting(true);
    try {
      if (mode === 'edit' && onSubmit) {
        await onSubmit(payloads[0]);
      } else if (onBatchSubmit) {
        await onBatchSubmit(payloads);
        setRows([makeEmptyRow()]);
      } else if (onSubmit) {
        for (const item of payloads) {
          await onSubmit(item);
        }
        setRows([makeEmptyRow()]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save customer record. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const hasAnyDuplicate = rows.some((r, idx) => getRowDuplicateInfo(r, idx) !== null);

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {mode === 'create' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="text-xs font-medium text-slate-600 tabular-nums">
            {rows.length} {rows.length === 1 ? 'customer row' : 'customer rows'} ready
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {rows.length > 1 && (
              <div className="flex items-center gap-1.5 text-xs text-slate-600 mr-1">
                <span>All consent:</span>
                <button
                  type="button"
                  onClick={() => setAllRowsConsent('yes')}
                  className="px-2 py-1 rounded border border-slate-200 hover:border-green-900 hover:text-green-900 font-semibold"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setAllRowsConsent('no')}
                  className="px-2 py-1 rounded border border-slate-200 hover:border-slate-400 font-semibold"
                >
                  No
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-green-900" aria-hidden="true" />
              <span>Quick Paste List</span>
            </button>
            <button
              type="button"
              onClick={() => addRows(1)}
              className="h-9 px-3 rounded-lg border border-green-900 bg-white text-xs font-semibold text-green-900 hover:bg-green-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Customer Row</span>
            </button>
            <button
              type="button"
              onClick={() => addRows(5)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              +5 Rows
            </button>
          </div>
        </div>
      )}

      {mode === 'create' && showPasteBox && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              Paste Multiple Customers (one per line)
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Format each line as <span className="font-mono">9876543210</span> or{' '}
              <span className="font-mono">Customer Name, 9876543210</span>.
            </p>
          </div>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Priya Sharma, 9876543210\n9811223344\nRahul Verma, 9900112233'}
            className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={applyQuickPaste}
              className="h-9 px-4 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800"
            >
              Add Pasted Rows
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {rows.map((row, idx) => {
          const dupMsg = getRowDuplicateInfo(row, idx);
          return (
            <div
              key={row.key}
              className={`rounded-xl border p-4 space-y-4 ${
                rows.length > 1 ? 'border-slate-200 bg-slate-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              {rows.length > 1 && (
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                  <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                    Customer #{String(idx + 1).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeRow(row.key)}
                    aria-label={`Remove customer row ${idx + 1}`}
                    className="h-8 px-2.5 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor={`customer-contact-${row.key}`}
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Contact Number <span className="text-red-600">*</span>
                  </label>
                  <input
                    id={`customer-contact-${row.key}`}
                    type="tel"
                    required
                    maxLength={25}
                    value={row.contactNumber}
                    onChange={(e) => updateRow(row.key, { contactNumber: e.target.value })}
                    placeholder="e.g., 9876543210"
                    className={`w-full h-11 rounded-lg border bg-white px-3.5 text-sm font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      dupMsg
                        ? 'border-red-400 focus:border-red-600 focus:ring-red-500/20'
                        : 'border-slate-300 focus:border-green-900 focus:ring-green-900/20'
                    }`}
                  />
                  {dupMsg ? (
                    <p className="mt-1 text-xs font-medium text-red-700">{dupMsg}</p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">
                      Required and unique (7–15 digits).
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`customer-name-${row.key}`}
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Customer Full Name{' '}
                    <span className="text-xs font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    id={`customer-name-${row.key}`}
                    type="text"
                    maxLength={120}
                    value={row.fullName}
                    onChange={(e) => updateRow(row.key, { fullName: e.target.value })}
                    placeholder="e.g., Priya Sharma (optional)"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                  />
                </div>
              </div>

              <div className="pt-1">
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  WhatsApp Marketing Consent
                </span>
                <div
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                  role="group"
                  aria-label="WhatsApp Marketing Consent"
                >
                  {(['yes', 'no'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => updateRow(row.key, { whatsappConsent: opt })}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        row.whatsappConsent === opt
                          ? opt === 'yes'
                            ? 'bg-green-900 text-white'
                            : 'bg-slate-800 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt === 'yes' ? 'Yes (Agreed)' : 'No'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-100">
        {mode === 'create' ? (
          <button
            type="button"
            onClick={() => addRows(1)}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 text-green-900" aria-hidden="true" />
            <span>Add Another Customer</span>
          </button>
        ) : (
          <div />
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-11 px-5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting || hasAnyDuplicate}
            className="h-11 px-6 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 active:bg-green-950 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900 focus-visible:ring-offset-2"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>
              {submitting
                ? mode === 'create'
                  ? rows.length > 1
                    ? `Saving ${rows.length} Customers...`
                    : 'Saving Customer...'
                  : 'Updating Customer...'
                : submitLabel ??
                  (mode === 'create'
                    ? rows.length > 1
                      ? `Save ${rows.length} Customers`
                      : 'Save Customer'
                    : 'Update Customer')}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}
