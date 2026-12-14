import { Eye, Pencil, ShieldOff, Trash2, UserPlus, Users } from 'lucide-react';
import type { Customer } from '../types';
import { formatDateTime } from '../utils/excelExport';

interface CustomerTableProps {
  customers: Customer[];
  loading: boolean;
  hasActiveFilter: boolean;
  suppressedPhones?: Set<string>;
  onView: (customer: Customer) => void;
  onEdit: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
  onOptOut?: (customer: Customer) => void;
  onAddNew: () => void;
  onClearFilter: () => void;
}

export function CustomerTable({
  customers,
  loading,
  hasActiveFilter,
  suppressedPhones,
  onView,
  onEdit,
  onDelete,
  onOptOut,
  onAddNew,
  onClearFilter,
}: CustomerTableProps) {
  if (loading) {
    return (
      <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse"
            >
              <div className="space-y-2 flex-1">
                <div className="h-4 w-44 rounded bg-slate-200" />
                <div className="h-3 w-72 rounded bg-slate-100" />
              </div>
              <div className="h-4 w-24 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (customers.length === 0) {
    return (
      <div className="border border-slate-200 rounded-xl bg-white px-6 py-12 text-center">
        <div className="mx-auto h-11 w-11 rounded-lg bg-green-900/10 text-green-900 flex items-center justify-center mb-3">
          <Users className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">
          {hasActiveFilter ? 'No matching customers found' : 'No customers registered yet'}
        </h3>
        <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
          {hasActiveFilter
            ? 'No customer records matched your current search or marketing consent filter.'
            : 'Start building the MM Mart customer database by registering your first customers.'}
        </p>
        <div className="mt-5 flex items-center justify-center gap-3">
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onClearFilter}
              className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Clear Search & Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={onAddNew}
              className="h-10 px-5 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Register Customers</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
      {/* Desktop & Tablet Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
              <th scope="col" className="py-3 pl-5 pr-3 whitespace-nowrap">
                ID
              </th>
              <th scope="col" className="py-3 px-3 whitespace-nowrap">
                Customer Name
              </th>
              <th scope="col" className="py-3 px-3 whitespace-nowrap">
                Contact Number
              </th>
              <th scope="col" className="py-3 px-3 whitespace-nowrap">
                WhatsApp Consent
              </th>
              <th scope="col" className="py-3 px-3 whitespace-nowrap">
                Registered On
              </th>
              <th scope="col" className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {customers.map((customer) => {
              const displayLabel = customer.fullName || customer.contactNumber;
              const isSuppressed = suppressedPhones?.has(customer.normalizedPhone) ?? false;
              const hasConsent = customer.whatsappConsent === 'yes' && !isSuppressed;

              return (
                <tr key={customer.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 pl-5 pr-3 font-mono text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
                    {customer.customerCode}
                  </td>
                  <td className="py-3.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onView(customer)}
                      className="text-left hover:text-green-900 hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900 rounded"
                    >
                      {customer.fullName ? (
                        customer.fullName
                      ) : (
                        <span className="font-normal text-slate-400 italic">Unnamed Customer</span>
                      )}
                    </button>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                    {customer.contactNumber}
                  </td>
                  <td className="py-3.5 px-3 text-xs whitespace-nowrap">
                    <span
                      className={`font-semibold ${
                        hasConsent ? 'text-green-900' : 'text-slate-500'
                      }`}
                    >
                      {hasConsent ? 'Yes' : isSuppressed ? 'Opted Out' : 'No'}
                    </span>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateTime(customer.createdAt)}
                  </td>
                  <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onView(customer)}
                        title="View customer details"
                        aria-label={`View details for ${displayLabel}`}
                        className="h-9 w-9 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(customer)}
                        title="Edit customer"
                        aria-label={`Edit ${displayLabel}`}
                        className="h-9 w-9 rounded-lg text-slate-600 hover:bg-green-50 hover:text-green-900 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      {onOptOut && hasConsent && (
                        <button
                          type="button"
                          onClick={() => onOptOut(customer)}
                          title="Mark opted out from marketing"
                          aria-label={`Opt out ${displayLabel}`}
                          className="h-9 w-9 rounded-lg text-slate-600 hover:bg-amber-50 hover:text-amber-700 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                        >
                          <ShieldOff className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(customer)}
                        title="Delete customer"
                        aria-label={`Delete ${displayLabel}`}
                        className="h-9 w-9 rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden divide-y divide-slate-200">
        {customers.map((customer) => {
          const displayLabel = customer.fullName || customer.contactNumber;
          const isSuppressed = suppressedPhones?.has(customer.normalizedPhone) ?? false;
          const hasConsent = customer.whatsappConsent === 'yes' && !isSuppressed;

          return (
            <div key={customer.id} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onView(customer)}
                    className="text-base font-semibold text-slate-900 hover:text-green-900 text-left truncate block w-full"
                  >
                    {customer.fullName ? (
                      customer.fullName
                    ) : (
                      <span className="font-normal text-slate-400 italic">Unnamed Customer</span>
                    )}
                  </button>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">{customer.customerCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className={hasConsent ? 'font-semibold text-green-900' : 'text-slate-500'}>
                      Consent: {hasConsent ? 'Yes' : isSuppressed ? 'Opted Out' : 'No'}
                    </span>
                  </div>
                </div>
                <span className="font-mono text-xs font-medium text-slate-800 tabular-nums shrink-0">
                  {customer.contactNumber}
                </span>
              </div>

              <div className="pt-1 flex items-center justify-between gap-3">
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {formatDateTime(customer.createdAt)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onView(customer)}
                    aria-label={`View details for ${displayLabel}`}
                    className="h-10 w-10 rounded-lg text-slate-600 hover:bg-slate-100 inline-flex items-center justify-center"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(customer)}
                    aria-label={`Edit ${displayLabel}`}
                    className="h-10 w-10 rounded-lg text-slate-600 hover:bg-green-50 hover:text-green-900 inline-flex items-center justify-center"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {onOptOut && hasConsent && (
                    <button
                      type="button"
                      onClick={() => onOptOut(customer)}
                      aria-label={`Opt out ${displayLabel}`}
                      className="h-10 w-10 rounded-lg text-slate-600 hover:bg-amber-50 hover:text-amber-700 inline-flex items-center justify-center"
                    >
                      <ShieldOff className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDelete(customer)}
                    aria-label={`Delete ${displayLabel}`}
                    className="h-10 w-10 rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 inline-flex items-center justify-center"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
