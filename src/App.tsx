import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Database,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  Store,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AdminAuthScreen } from './components/AdminAuthScreen';
import { CustomerForm } from './components/CustomerForm';
import {
  CustomerDetailModal,
  CustomerFormModal,
  DeleteConfirmModal,
  ExportExcelModal,
} from './components/CustomerModals';
import { CustomerTable } from './components/CustomerTable';
import { HomePage } from './components/HomePage';
import { WhatsAppMarketingView } from './components/WhatsAppMarketingView';
import type {
  AdminProfile,
  AuthStatusResponse,
  ConsentStatus,
  Customer,
  CustomerFilterMode,
  CustomerFormPayload,
  CustomerStats,
} from './types';
import {
  ApiError,
  createCustomersBatch,
  deleteCustomer,
  fetchAuthStatus,
  fetchCustomers,
  fetchMarketingDashboard,
  isStaticHostMode,
  logoutAdmin,
  updateCustomer,
  updateCustomerPreferences,
} from './utils/api';
import {
  exportCustomersToExcel,
  formatDateTime,
  type ExportScope,
} from './utils/excelExport';

type AdminSection =
  | 'dashboard'
  | 'register'
  | 'all_customers'
  | 'database'
  | 'export'
  | 'whatsapp'
  | 'campaign_history'
  | 'whatsapp_settings'
  | 'account';

const EMPTY_STATS: CustomerStats = {
  total: 0,
  addedToday: 0,
  recent7Days: 0,
  withName: 0,
  withConsent: 0,
  eligibleContacts: 0,
};

export default function App() {
  const [viewMode, setViewMode] = useState<'home' | 'admin'>('home');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [admin, setAdmin] = useState<AdminProfile | null>(null);

  const [activeSection, setActiveSection] = useState<AdminSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [suppressedPhones, setSuppressedPhones] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<CustomerStats>(EMPTY_STATS);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [customerFilter, setCustomerFilter] = useState<CustomerFilterMode>('all');

  // Modals
  const [formModalMode, setFormModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Initial auth status check
  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((status) => {
        if (active) setAuthStatus(status);
      })
      .catch(() => {
        if (active) setAuthStatus({ needsSetup: false, usesEnvPasscode: false });
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCustomers = useCallback(async (token: string) => {
    setDataLoading(true);
    setDataError(null);
    try {
      const [custResp, mktResp] = await Promise.all([
        fetchCustomers(token),
        fetchMarketingDashboard(token).catch(() => null),
      ]);
      setAllCustomers(custResp.customers);
      setStats(custResp.stats);
      if (mktResp) {
        setSuppressedPhones(
          new Set(mktResp.suppressionList.map((s) => s.normalizedPhone))
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthToken(null);
        setAdmin(null);
        return;
      }
      setDataError(err instanceof Error ? err.message : 'Unable to load customer records.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authToken) {
      void loadCustomers(authToken);
    }
  }, [authToken, loadCustomers]);

  const handleAuthenticated = useCallback((token: string, profile: AdminProfile) => {
    setAuthToken(token);
    setAdmin(profile);
    setAuthStatus({ needsSetup: false, usesEnvPasscode: false });
  }, []);

  const handleSignOut = useCallback(async () => {
    if (authToken) {
      try {
        await logoutAdmin(authToken);
      } catch {
        // Ignore network errors during logout
      }
    }
    setAuthToken(null);
    setAdmin(null);
    setAllCustomers([]);
    setSuppressedPhones(new Set());
    setStats(EMPTY_STATS);
    setActiveSection('dashboard');
    setSearchTerm('');
    setCustomerFilter('all');
    try {
      const latestStatus = await fetchAuthStatus();
      setAuthStatus(latestStatus);
    } catch {
      // keep existing status
    }
  }, [authToken]);

  // Filtered customers for table & "Export Filtered"
  const filteredCustomers = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const queryDigits = searchTerm.replace(/\D/g, '');

    return allCustomers.filter((customer) => {
      const isSuppressed = suppressedPhones.has(customer.normalizedPhone);
      const hasConsent = customer.whatsappConsent === 'yes' && !isSuppressed;

      if (customerFilter === 'consent_yes' && !hasConsent) return false;
      if (customerFilter === 'consent_no' && hasConsent) return false;

      if (!query) return true;
      const matchesName = customer.fullName.toLowerCase().includes(query);
      const matchesPhone =
        customer.contactNumber.toLowerCase().includes(query) ||
        (queryDigits.length > 0 && customer.normalizedPhone.includes(queryDigits));
      const matchesCode = customer.customerCode.toLowerCase().includes(query);
      return matchesName || matchesPhone || matchesCode;
    });
  }, [allCustomers, suppressedPhones, searchTerm, customerFilter]);

  const recentCustomers = useMemo(() => allCustomers.slice(0, 5), [allCustomers]);

  const existingPhones = useMemo(
    () =>
      allCustomers.map((c) => ({
        id: c.id,
        normalizedPhone: c.normalizedPhone,
        fullName: c.fullName,
      })),
    [allCustomers]
  );

  const hasActiveFilter = searchTerm.trim().length > 0 || customerFilter !== 'all';

  async function handleCreateCustomersBatch(payloads: CustomerFormPayload[]) {
    if (!authToken) return;
    const result = await createCustomersBatch(authToken, payloads);
    setAllCustomers((prev) => [...result.created, ...prev]);
    setStats(result.stats);
    setFormModalMode(null);
    if (result.created.length === 1) {
      const first = result.created[0];
      const label = first.fullName || first.contactNumber;
      showToast(`Registered ${label} (${first.customerCode}).`);
    } else {
      showToast(`Registered ${result.created.length} customers.`);
    }
  }

  async function handleUpdateCustomer(payload: CustomerFormPayload) {
    if (!authToken || !editingCustomer) return;
    const result = await updateCustomer(authToken, editingCustomer.id, payload);
    setAllCustomers((prev) =>
      prev.map((item) => (item.id === result.customer.id ? result.customer : item))
    );
    setStats(result.stats);
    setSuppressedPhones((prev) => {
      const next = new Set(prev);
      if (result.customer.whatsappConsent === 'yes') {
        next.delete(result.customer.normalizedPhone);
      } else {
        next.add(result.customer.normalizedPhone);
      }
      return next;
    });
    setEditingCustomer(null);
    setFormModalMode(null);
    if (detailCustomer?.id === result.customer.id) {
      setDetailCustomer(result.customer);
    }
    const label = result.customer.fullName || result.customer.contactNumber;
    showToast(`Updated details for ${label}.`);
  }

  async function handleUpdateCustomerPreferences(
    customer: Customer,
    patch: { whatsappConsent?: ConsentStatus; reason?: string }
  ) {
    if (!authToken) return;
    const result = await updateCustomerPreferences(authToken, customer.id, patch);
    setAllCustomers((prev) =>
      prev.map((item) => (item.id === result.customer.id ? result.customer : item))
    );
    setStats(result.stats);
    setSuppressedPhones((prev) => {
      const next = new Set(prev);
      if (result.customer.whatsappConsent === 'yes') {
        next.delete(result.customer.normalizedPhone);
      } else {
        next.add(result.customer.normalizedPhone);
      }
      return next;
    });
    if (detailCustomer?.id === result.customer.id) {
      setDetailCustomer(result.customer);
    }
    const label = result.customer.fullName || result.customer.contactNumber;
    if (patch.whatsappConsent === 'no') {
      showToast(`Marked ${label} as opted out and added to suppression list.`);
    } else {
      showToast(`Updated WhatsApp preferences for ${label}.`);
    }
  }

  async function handleConfirmDelete() {
    if (!authToken || !deleteTarget) return;
    setDeleting(true);
    try {
      const result = await deleteCustomer(authToken, deleteTarget.id);
      setAllCustomers((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setStats(result.stats);
      if (detailCustomer?.id === deleteTarget.id) {
        setDetailCustomer(null);
      }
      const label = deleteTarget.fullName || deleteTarget.contactNumber;
      showToast(`Deleted record for ${label}.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete customer record.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport(scope: ExportScope) {
    const targetCustomers = scope === 'all' ? allCustomers : filteredCustomers;

    if (targetCustomers.length === 0) {
      showToast('No customer records match this export selection.');
      return;
    }

    try {
      const filename = await exportCustomersToExcel(targetCustomers, scope);
      setExportModalOpen(false);
      showToast(`Downloaded ${filename} (${targetCustomers.length} records).`);
    } catch {
      showToast('Unable to generate Excel file. Please try again.');
    }
  }

  if (viewMode === 'home') {
    return (
      <HomePage
        isAuthenticated={Boolean(authToken && admin)}
        onOpenAdminPanel={() => setViewMode('admin')}
      />
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 rounded-lg bg-[#064E3B] text-white flex items-center justify-center">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-600">Loading MM Mart Admin Panel...</p>
        </div>
      </div>
    );
  }

  if (!authToken || !admin) {
    return (
      <AdminAuthScreen
        authStatus={authStatus ?? { needsSetup: false, usesEnvPasscode: false }}
        onAuthenticated={handleAuthenticated}
        onBackToHome={() => setViewMode('home')}
      />
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'register', label: 'Customer Registration', icon: UserPlus },
    { id: 'all_customers', label: 'All Customers', icon: Users },
    { id: 'database', label: 'Customer Database', icon: Database },
    { id: 'export', label: 'Excel Export', icon: FileSpreadsheet },
    { id: 'whatsapp', label: 'WhatsApp Marketing', icon: MessageSquare },
    { id: 'campaign_history', label: 'Campaign History', icon: History },
    { id: 'whatsapp_settings', label: 'WhatsApp Settings', icon: Settings },
    { id: 'account', label: 'Account Settings', icon: UserCog },
  ];

  const sectionTitles: Record<AdminSection, string> = {
    dashboard: 'Dashboard',
    register: 'Customer Registration',
    all_customers: 'All Customers',
    database: 'Customer Database',
    export: 'Excel Export',
    whatsapp: 'WhatsApp Marketing',
    campaign_history: 'Campaign History',
    whatsapp_settings: 'WhatsApp Settings',
    account: 'Account Settings',
  };

  return (
    <div className="min-h-screen bg-slate-50/60 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-[#064E3B] text-white flex items-center justify-center shrink-0">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-wider text-[#033D30] truncate">
              ADMIN PANEL
            </div>
            <div className="text-xs text-slate-500 truncate">MM Mart Operations</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Admin Panel navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full h-10 px-3.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#064E3B] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <button
            type="button"
            onClick={() => setViewMode('home')}
            className="w-full h-9 px-3 rounded-lg border border-[#D4AF37]/50 bg-[#F8F5EC]/60 text-xs font-semibold text-[#033D30] hover:bg-[#F8F5EC] transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>MM Mart Homepage</span>
          </button>

          <div className="min-w-0 pt-1">
            <div className="text-xs font-semibold text-slate-900 truncate">{admin.name}</div>
            <div className="text-xs text-slate-500 truncate">{admin.email}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-xl">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-8 w-8 rounded-lg bg-[#064E3B] text-white flex items-center justify-center">
                  <Store className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-sm font-bold tracking-wider text-[#033D30]">
                  ADMIN PANEL
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full h-10 px-3.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                      isActive
                        ? 'bg-[#064E3B] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setViewMode('home');
                }}
                className="w-full h-9 px-3 rounded-lg border border-[#D4AF37]/50 bg-[#F8F5EC]/60 text-xs font-semibold text-[#033D30] flex items-center justify-center gap-2"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>MM Mart Homepage</span>
              </button>
              <div>
                <div className="text-xs font-semibold text-slate-900 truncate">{admin.name}</div>
                <div className="text-xs text-slate-500 truncate">{admin.email}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-10 w-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 font-medium whitespace-nowrap">
                ADMIN PANEL
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-bold text-slate-900 truncate">
                {sectionTitles[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="h-10 px-3.5 sm:px-4 rounded-lg border border-[#064E3B] bg-white text-[#064E3B] text-xs sm:text-sm font-semibold hover:bg-green-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#064E3B]"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Export to Excel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setFormModalMode('create');
              }}
              className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-[#033D30] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#064E3B] focus-visible:ring-offset-2"
            >
              <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Add New Customer</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto space-y-6">
          {dataError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-4"
            >
              <span>{dataError}</span>
              <button
                type="button"
                onClick={() => authToken && loadCustomers(authToken)}
                className="text-xs font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <>
              {/* KPI Summary Strip */}
              <section aria-label="Customer statistics">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>Total Registered Customers</span>
                      <Users className="h-4 w-4 text-green-900" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
                      {stats.total}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Permanent records in MM Mart database
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>Added Today</span>
                      <CalendarCheck className="h-4 w-4 text-green-900" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
                      {stats.addedToday}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">New registrations today</p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>Recently Added (7 Days)</span>
                      <Clock className="h-4 w-4 text-green-900" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
                      {stats.recent7Days}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      New customer registrations this week
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>Named Customers</span>
                      <UserCheck className="h-4 w-4 text-green-900" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-3xl font-bold text-slate-900 font-mono tabular-nums">
                      {stats.withName}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Records with customer name saved
                    </p>
                  </div>
                </div>
              </section>

              {/* Recently Added Strip */}
              <section
                aria-label="Recently added customers"
                className="rounded-xl border border-slate-200 bg-white"
              >
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Recently Added Customers
                    </h2>
                    <p className="text-xs text-slate-500">
                      Latest entries saved in the MM Mart registry
                    </p>
                  </div>
                </div>

                {recentCustomers.length === 0 ? (
                  <div className="px-5 py-6 text-sm text-slate-500">
                    No recent customer registrations yet. Click{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCustomer(null);
                        setFormModalMode('create');
                      }}
                      className="font-semibold text-green-900 hover:underline"
                    >
                      Add New Customer
                    </button>{' '}
                    to register your first customer.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {recentCustomers.map((customer) => (
                      <div
                        key={customer.id}
                        className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                            {customer.customerCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDetailCustomer(customer)}
                            className="font-semibold text-sm text-slate-900 hover:text-green-900 truncate text-left"
                          >
                            {customer.fullName || (
                              <span className="font-normal text-slate-400 italic">
                                Unnamed Customer
                              </span>
                            )}
                          </button>
                          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-xs text-slate-600 tabular-nums hidden sm:inline">
                            {customer.contactNumber}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs shrink-0">
                          <span className="font-mono text-slate-600 tabular-nums sm:hidden">
                            {customer.contactNumber}
                          </span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {formatDateTime(customer.createdAt)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Search & Full Customer Table */}
              <section aria-label="Customer records management" className="space-y-4">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search
                      className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search by customer name, mobile number, or ID..."
                      aria-label="Search customers by name or mobile number"
                      className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                      role="group"
                      aria-label="Filter by WhatsApp marketing consent"
                    >
                      {(
                        [
                          { id: 'all', label: `All (${stats.total})` },
                          { id: 'consent_yes', label: `Consent (${stats.eligibleContacts})` },
                          { id: 'consent_no', label: 'No Consent' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCustomerFilter(tab.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                            customerFilter === tab.id
                              ? 'bg-green-900 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setExportModalOpen(true)}
                      className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-green-900 hover:text-green-900 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-green-900" aria-hidden="true" />
                      <span>Export Excel</span>
                    </button>
                  </div>
                </div>

                <CustomerTable
                  customers={filteredCustomers}
                  loading={dataLoading}
                  hasActiveFilter={hasActiveFilter}
                  suppressedPhones={suppressedPhones}
                  onView={(customer) => setDetailCustomer(customer)}
                  onEdit={(customer) => {
                    setEditingCustomer(customer);
                    setFormModalMode('edit');
                  }}
                  onOptOut={(customer) =>
                    void handleUpdateCustomerPreferences(customer, {
                      whatsappConsent: 'no',
                      reason: 'Marked opt-out by administrator',
                    })
                  }
                  onDelete={(customer) => setDeleteTarget(customer)}
                  onAddNew={() => {
                    setEditingCustomer(null);
                    setFormModalMode('create');
                  }}
                  onClearFilter={() => {
                    setSearchTerm('');
                    setCustomerFilter('all');
                  }}
                />
              </section>
            </>
          )}

          {(activeSection === 'all_customers' || activeSection === 'database') && (
            <section
              aria-label={
                activeSection === 'all_customers' ? 'All registered customers' : 'Customer database'
              }
              className="space-y-4"
            >
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                <div className="relative flex-1 max-w-lg">
                  <Search
                    className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search customer by name, contact number, or ID..."
                    aria-label="Search customers by name or mobile number"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div
                    className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                    role="group"
                    aria-label="Filter by WhatsApp marketing consent"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${stats.total})` },
                        { id: 'consent_yes', label: `With Consent (${stats.eligibleContacts})` },
                        { id: 'consent_no', label: 'No Consent' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCustomerFilter(tab.id)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          customerFilter === tab.id
                            ? 'bg-green-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setExportModalOpen(true)}
                    className="h-10 px-4 rounded-lg border border-green-900 bg-white text-xs font-semibold text-green-900 hover:bg-green-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                    <span>Export Filtered / All</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span className="tabular-nums">
                  Showing {filteredCustomers.length} of {stats.total} registered customers
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setCustomerFilter('all');
                    }}
                    className="font-semibold text-green-900 hover:underline"
                  >
                    Reset Filters
                  </button>
                )}
              </div>

              <CustomerTable
                customers={filteredCustomers}
                loading={dataLoading}
                hasActiveFilter={hasActiveFilter}
                suppressedPhones={suppressedPhones}
                onView={(customer) => setDetailCustomer(customer)}
                onEdit={(customer) => {
                  setEditingCustomer(customer);
                  setFormModalMode('edit');
                }}
                onOptOut={(customer) =>
                  void handleUpdateCustomerPreferences(customer, {
                    whatsappConsent: 'no',
                    reason: 'Marked opt-out by administrator',
                  })
                }
                onDelete={(customer) => setDeleteTarget(customer)}
                onAddNew={() => {
                  setEditingCustomer(null);
                  setFormModalMode('create');
                }}
                onClearFilter={() => {
                  setSearchTerm('');
                  setCustomerFilter('all');
                }}
              />
            </section>
          )}

          {activeSection === 'export' && (
            <section aria-label="Excel Export Center" className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                <div className="pb-4 border-b border-slate-100">
                  <h2 className="text-xl font-bold text-slate-900">
                    Export Customer Records to Excel (.xlsx)
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Download permanent MM Mart customer records with Customer ID, Full Name, Contact
                    Number, WhatsApp Marketing Consent, and Registration Date.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="text-sm font-bold text-slate-900">
                        All Registered Customers
                      </div>
                      <p className="text-xs text-slate-600">
                        Export every customer saved in the MM Mart database regardless of current
                        search filters.
                      </p>
                      <div className="font-mono text-lg font-bold text-[#064E3B] tabular-nums pt-1">
                        {allCustomers.length} records
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={allCustomers.length === 0}
                      onClick={() => void handleExport('all')}
                      className="h-10 px-4 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#033D30] inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                      <span>Download All Customers (.xlsx)</span>
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="text-sm font-bold text-slate-900">
                        Current Search / Filtered View
                      </div>
                      <p className="text-xs text-slate-600">
                        {hasActiveFilter
                          ? 'Export only the records matching your active search and consent filter.'
                          : 'No filter is currently active—exports the complete directory.'}
                      </p>
                      <div className="font-mono text-lg font-bold text-slate-900 tabular-nums pt-1">
                        {filteredCustomers.length} records
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={filteredCustomers.length === 0}
                      onClick={() => void handleExport('filtered')}
                      className="h-10 px-4 rounded-lg border border-[#064E3B] bg-white text-[#064E3B] text-xs font-semibold hover:bg-green-50 inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                      <span>Download Filtered Results (.xlsx)</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeSection === 'register' && (
            <section
              aria-label="Customer registration form"
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
                <div className="mb-6 pb-4 border-b border-slate-100">
                  <h2 className="text-xl font-bold text-slate-900">
                    Register Single or Multiple Customers
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Add one customer or multiple customers at the same time. Duplicate contact
                    numbers are automatically prevented.
                  </p>
                </div>

                <CustomerForm
                  mode="create"
                  existingPhones={existingPhones}
                  onBatchSubmit={handleCreateCustomersBatch}
                />
              </div>

              <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    Latest Registrations
                  </h3>
                  <span className="font-mono text-xs font-semibold text-green-900 tabular-nums">
                    {stats.total} total
                  </span>
                </div>

                {recentCustomers.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Registered customers will appear here immediately after saving.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {recentCustomers.map((c) => (
                      <div key={c.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setDetailCustomer(c)}
                            className="text-sm font-semibold text-slate-900 hover:text-green-900 truncate block text-left"
                          >
                            {c.fullName || (
                              <span className="font-normal text-slate-400 italic">
                                Unnamed Customer
                              </span>
                            )}
                          </button>
                          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                            {c.contactNumber}
                          </div>
                        </div>
                        <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                          {c.customerCode}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {(activeSection === 'whatsapp' ||
            activeSection === 'campaign_history' ||
            activeSection === 'whatsapp_settings') && (
            <WhatsAppMarketingView
              authToken={authToken}
              customers={allCustomers}
              initialTab={
                activeSection === 'campaign_history'
                  ? 'history'
                  : activeSection === 'whatsapp_settings'
                    ? 'settings'
                    : 'overview'
              }
              onUpdateCustomerPreferences={handleUpdateCustomerPreferences}
              onToast={showToast}
            />
          )}

          {activeSection === 'account' && (
            <section aria-label="Administrator Account Settings" className="max-w-2xl space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
                <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Account Settings</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Signed-in MM Mart administrator profile and session controls
                    </p>
                  </div>
                  <ShieldCheck className="h-6 w-6 text-[#064E3B] shrink-0" aria-hidden="true" />
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <dt className="text-xs font-medium text-slate-500">Administrator Name</dt>
                    <dd className="mt-1 font-semibold text-slate-900">{admin.name}</dd>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <dt className="text-xs font-medium text-slate-500">Administrator Email</dt>
                    <dd className="mt-1 font-mono text-xs font-medium text-slate-900 break-all">
                      {admin.email}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 sm:col-span-2">
                    <dt className="text-xs font-medium text-slate-500">Data Persistence Mode</dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {isStaticHostMode()
                        ? 'Static Browser Database (IndexedDB)'
                        : 'Protected Server Database (Authenticated API)'}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setViewMode('home')}
                    className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:border-[#064E3B] hover:text-[#064E3B] inline-flex items-center gap-2"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>View MM Mart Homepage</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="h-10 px-4 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#033D30] inline-flex items-center gap-2"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign Out of Admin Panel</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Modals */}
      <CustomerFormModal
        isOpen={formModalMode !== null}
        mode={formModalMode ?? 'create'}
        customer={editingCustomer}
        existingPhones={existingPhones}
        onClose={() => {
          setFormModalMode(null);
          setEditingCustomer(null);
        }}
        onSubmit={handleUpdateCustomer}
        onBatchSubmit={handleCreateCustomersBatch}
      />

      <CustomerDetailModal
        customer={detailCustomer}
        onClose={() => setDetailCustomer(null)}
        onEdit={(customer) => {
          setDetailCustomer(null);
          setEditingCustomer(customer);
          setFormModalMode('edit');
        }}
        onDelete={(customer) => {
          setDeleteTarget(customer);
        }}
        onUpdatePreferences={handleUpdateCustomerPreferences}
      />

      <DeleteConfirmModal
        customer={deleteTarget}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <ExportExcelModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        totalCount={allCustomers.length}
        filteredCount={filteredCustomers.length}
        hasActiveFilter={hasActiveFilter}
        onExport={handleExport}
      />

      {/* Non-blocking Confirmation Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-green-900/20 bg-green-900 text-white px-4 py-3 shadow-lg flex items-center gap-3 text-sm"
        >
          <CheckCircle2 className="h-4 w-4 text-green-200 shrink-0" aria-hidden="true" />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-green-200 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
