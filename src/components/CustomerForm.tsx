import { useEffect, useState, type FormEvent } from 'react';
import { Check, UserCheck, UserPlus, Users } from 'lucide-react';
import type { AgeCategory, Customer, CustomerFormPayload } from '../types';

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
  const [address, setAddress] = useState(initialCustomer?.address ?? '');
  const [ageCategory, setAgeCategory] = useState<AgeCategory | ''>(
    initialCustomer?.ageCategory ?? ''
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setFullName(initialCustomer?.fullName ?? '');
    setContactNumber(initialCustomer?.contactNumber ?? '');
    setAddress(initialCustomer?.address ?? '');
    setAgeCategory(initialCustomer?.ageCategory ?? '');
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
    const trimmedAddress = address.trim().replace(/\s+/g, ' ');

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError('Customer Full Name is required (between 2 and 120 characters).');
      return;
    }

    if (!/^[+\d\s()-]+$/.test(trimmedPhone)) {
      setError('Contact Number can only contain digits, spaces, +, hyphens, or parentheses.');
      return;
    }

    const digits = normalizeDigits(trimmedPhone);
    if (digits.length < 7 || digits.length > 15) {
      setError('Contact Number must contain between 7 and 15 digits.');
      return;
    }

    if (liveDuplicate) {
      setError(
        `Duplicate mobile number: ${trimmedPhone} is already registered to ${liveDuplicate.fullName}.`
      );
      return;
    }

    if (trimmedAddress.length < 5 || trimmedAddress.length > 400) {
      setError('Complete Address is required (between 5 and 400 characters).');
      return;
    }

    if (ageCategory !== 'above_18' && ageCategory !== 'below_18') {
      setError('Please select an Age Category (Above 18 Years or Below 18 Years).');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        fullName: trimmedName,
        contactNumber: trimmedPhone,
        address: trimmedAddress,
        ageCategory,
      });
      if (mode === 'create') {
        setFullName('');
        setContactNumber('');
        setAddress('');
        setAgeCategory('');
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
          Customer Full Name <span className="text-red-600">*</span>
        </label>
        <input
          id="customer-full-name"
          type="text"
          required
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="e.g., Priya Sharma"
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
            Already registered to {liveDuplicate.fullName}. Duplicate mobile numbers are not permitted.
          </p>
        ) : (
          <p className="mt-1.5 text-xs text-slate-500">
            Must be unique (7–15 digits). Prevents duplicate customer entries.
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor="customer-address"
          className="block text-sm font-semibold text-slate-800 mb-1.5"
        >
          Complete Address <span className="text-red-600">*</span>
        </label>
        <textarea
          id="customer-address"
          required
          rows={3}
          maxLength={400}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="House / Flat No., Street, Landmark, City, PIN Code"
          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20 resize-y"
        />
      </div>

      <fieldset>
        <legend className="block text-sm font-semibold text-slate-800 mb-2">
          Age Category <span className="text-red-600">*</span>
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Age Category">
          <label
            className={`relative flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors ${
              ageCategory === 'above_18'
                ? 'border-green-900 bg-green-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
            }`}
          >
            <input
              type="radio"
              name="ageCategory"
              value="above_18"
              checked={ageCategory === 'above_18'}
              onChange={() => setAgeCategory('above_18')}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 h-5 w-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                ageCategory === 'above_18'
                  ? 'border-green-900 bg-green-900 text-white'
                  : 'border-slate-300 bg-white'
              }`}
            >
              {ageCategory === 'above_18' && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <UserCheck className="h-4 w-4 text-green-900 shrink-0" aria-hidden="true" />
                <span>Above 18 Years</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">Adult customer (18+ years)</p>
            </div>
          </label>

          <label
            className={`relative flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors ${
              ageCategory === 'below_18'
                ? 'border-green-900 bg-green-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
            }`}
          >
            <input
              type="radio"
              name="ageCategory"
              value="below_18"
              checked={ageCategory === 'below_18'}
              onChange={() => setAgeCategory('below_18')}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 h-5 w-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                ageCategory === 'below_18'
                  ? 'border-green-900 bg-green-900 text-white'
                  : 'border-slate-300 bg-white'
              }`}
            >
              {ageCategory === 'below_18' && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Users className="h-4 w-4 text-green-900 shrink-0" aria-hidden="true" />
                <span>Below 18 Years</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">Minor customer (under 18)</p>
            </div>
          </label>
        </div>
      </fieldset>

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
