import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import type { Customer, CustomerFormPayload } from '../types';

interface CustomerFormProps {
  mode: 'create' | 'edit';
  initialCustomer?: Customer | null;
  existingPhones?: Array<{ id: number; normalizedPhone: string; fullName: string }>;
  onSubmit: (payload: CustomerFormPayload) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function CustomerForm({
  mode,
  initialCustomer,
  existingPhones = [],
  onSubmit,
  onCancel,
  submitLabel,
}: CustomerFormProps) {
  const [fullName, setFullName] = useState(initialCustomer?.fullName ?? '');
  const [contactNumber, setContactNumber] = useState(initialCustomer?.contactNumber ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setFullName(initialCustomer?.fullName ?? '');
    setContactNumber(initialCustomer?.contactNumber ?? '');
    setError(null);
  }, [initialCustomer, mode]);

  const normalizedInputPhone = normalizeDigits(contactNumber);
  const liveDuplicate =
    normalizedInputPhone.length >= 7
      ? existingPhones.find(
          (entry) =>
            entry.normalizedPhone === normalizedInputPhone &&
            entry.id !== initialCustomer?.id
        )
      : undefined;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const trimmedName = fullName.trim().replace(/\s+/g, ' ');
    const trimmedPhone = contactNumber.trim();

    if (trimmedName.length > 120) {
      setError('Customer Full Name cannot exceed 120 characters.');
      return;
    }

    if (!trimmedPhone || !/^[+\d\s()-]+$/.test(trimmedPhone)) {
      setError('Contact Number is required and can only contain digits, spaces, +, hyphens, or parentheses.');
      return;
    }

    const digits = normalizeDigits(trimmedPhone);
    if (digits.length < 7 || digits.length > 15) {
      setError('Contact Number must contain between 7 and 15 digits.');
      return;
    }

    if (liveDuplicate) {
      setError(
        `Duplicate mobile number: ${trimmedPhone} is already registered${
          liveDuplicate.fullName ? ` to ${liveDuplicate.fullName}` : ''
        }.`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        fullName: trimmedName,
        contactNumber: trimmedPhone,
      });
      if (mode === 'create') {
        setFullName('');
        setContactNumber('');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save customer record. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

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

      <div>
        <label
          htmlFor="customer-full-name"
          className="block text-sm font-semibold text-slate-800 mb-1.5"
        >
          Customer Full Name{' '}
          <span className="text-xs font-normal text-slate-400">(Optional)</span>
        </label>
        <input
          id="customer-full-name"
          type="text"
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="e.g., Priya Sharma (optional)"
          className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
        />
      </div>

      <div>
        <label
          htmlFor="customer-contact-number"
          className="block text-sm font-semibold text-slate-800 mb-1.5"
        >
          Contact Number <span className="text-red-600">*</span>
        </label>
        <input
          id="customer-contact-number"
          type="tel"
          required
          maxLength={25}
          value={contactNumber}
          onChange={(e) => setContactNumber(e.target.value)}
          placeholder="e.g., 9876543210"
          className={`w-full h-11 rounded-lg border bg-white px-3.5 text-sm font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
            liveDuplicate
              ? 'border-red-400 focus:border-red-600 focus:ring-red-500/20'
              : 'border-slate-300 focus:border-green-900 focus:ring-green-900/20'
          }`}
        />
        {liveDuplicate ? (
          <p className="mt-1.5 text-xs font-medium text-red-700">
            Already registered{liveDuplicate.fullName ? ` to ${liveDuplicate.fullName}` : ''}. Duplicate mobile numbers are not permitted.
          </p>
        ) : (
          <p className="mt-1.5 text-xs text-slate-500">
            Required and must be unique (7–15 digits). Prevents duplicate customer entries.
          </p>
        )}
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-2 border-t border-slate-100">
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
          disabled={submitting || Boolean(liveDuplicate)}
          className="h-11 px-6 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 active:bg-green-950 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900 focus-visible:ring-offset-2"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>
            {submitting
              ? mode === 'create'
                ? 'Saving Customer...'
                : 'Updating Customer...'
              : submitLabel ??
                (mode === 'create' ? 'Save Customer' : 'Update Customer')}
          </span>
        </button>
      </div>
    </form>
  );
}
