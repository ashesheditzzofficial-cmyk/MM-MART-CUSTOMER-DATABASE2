import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Store,
  UserCheck,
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
import type {
  AdminProfile,
  AgeCategory,
  AuthStatusResponse,
  Customer,
  CustomerFormPayload,
  CustomerStats,
} from './types';
import {
  ApiError,
  createCustomer,
  deleteCustomer,
  fetchAuthStatus,
  fetchCustomers,
  logoutAdmin,
  updateCustomer,
} from './utils/api';
import {
  exportCustomersToExcel,
  formatAgeCategoryLabel,
  formatDateTime,
  type ExportScope,
} from './utils/excelExport';

type NavSection = 'overview' | 'customers' | 'register';

const EMPTY_STATS: CustomerStats = {
  total: 0,
  above18: 0,
  below18: 0,
  recent7Days: 0,
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [admin, setAdmin] = useState<AdminProfile | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [stats, setStats] = useState<CustomerStats>(EMPTY_STATS);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [ageFilter, setAgeFilter] = useState<'all' | AgeCategory>('all');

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
      const response = await fetchCustomers(token);
      setAllCustomers(response.customers);
      setStats(response.stats);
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
    setStats(EMPTY_STATS);
    setSearchTerm('');
    setAgeFilter('all');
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
      if (ageFilter !== 'all' && customer.ageCategory !== ageFilter) {
        return false;
      }
      if (!query) return true;
      const matchesName = customer.fullName.toLowerCase().includes(query);
      const matchesPhone =
        customer.contactNumber.toLowerCase().includes(query) ||
        (queryDigits.length > 0 && customer.normalizedPhone.includes(queryDigits));
      const matchesCode = customer.customerCode.toLowerCase().includes(query);
      return matchesName || matchesPhone || matchesCode;
    });
  }, [allCustomers, searchTerm, ageFilter]);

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

  const hasActiveFilter = searchTerm.trim().length > 0 || ageFilter !== 'all';

  async function handleCreateCustomer(payload: CustomerFormPayload) {
    if (!authToken) return;
    const result = await createCustomer(authToken, payload);
    setAllCustomers((prev) => [result.customer, ...prev]);
    setStats(result.stats);
    setFormModalMode(null);
    showToast(`Registered ${result.customer.fullName} (${result.customer.customerCode}).`);
  }

  async function handleUpdateCustomer(payload: CustomerFormPayload) {
    if (!authToken || !editingCustomer) return;
    const result = await updateCustomer(authToken, editingCustomer.id, payload);
    setAllCustomers((prev) =>
      prev.map((item) => (item.id === result.customer.id ? result.customer : item))
    );
    setStats(result.stats);
    setEditingCustomer(null);
    setFormModalMode(null);
    if (detailCustomer?.id === result.customer.id) {
      setDetailCustomer(result.customer);
    }
    showToast(`Updated details for ${result.customer.fullName}.`);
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
      showToast(`Deleted record for ${deleteTarget.fullName}.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete customer record.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport(scope: ExportScope) {
    let targetCustomers: Customer[] = [];
    if (scope === 'all') {
      targetCustomers = allCustomers;
    } else if (scope === 'above_18') {
      targetCustomers = allCustomers.filter((c) => c.ageCategory === 'above_18');
    } else if (scope === 'below_18') {
      targetCustomers = allCustomers.filter((c) => c.ageCategory === 'below_18');
    } else {
      targetCustomers = filteredCustomers;
    }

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

  if (authLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 rounded-lg bg-green-900 text-white flex items-center justify-center">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-600">Loading MM Mart Admin Portal...</p>
        </div>
      </div>
    );
  }

  if (!authToken || !admin) {
    return (
      <AdminAuthScreen
        authStatus={authStatus ?? { needsSetup: false, usesEnvPasscode: false }}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const above18Percent =
    stats.total > 0 ? Math.round((stats.above18 / stats.total) * 100) : 0;
  const below18Percent =
    stats.total > 0 ? Math.round((stats.below18 / stats.total) * 100) : 0;

  const navItems: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'customers', label: 'Customer Directory', icon: Users },
    { id: 'register', label: 'Register Customer', icon: UserPlus },
  ];

  const sectionTitles: Record<NavSection, string> = {
    overview: 'Dashboard Overview',
    customers: 'Customer Directory',
    register: 'Register New Customer',
  };

  return (
    <div className="min-h-screen bg-slate-50/60 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-green-900 text-white flex items-center justify-center shrink-0">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-slate-900 truncate">
              MM Mart
            </div>
            <div className="text-xs text-slate-500 truncate">Customer Database</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full h-11 px-3.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-green-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">{admin.name}</div>
            <div className="text-xs text-slate-500 truncate">{admin.email}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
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
                <div className="h-8 w-8 rounded-lg bg-green-900 text-white flex items-center justify-center">
                  <Store className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-base font-bold text-slate-900">MM Mart</span>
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
            <nav className="flex-1 p-3 space-y-1">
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
                    className={`w-full h-11 px-3.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                      isActive
                        ? 'bg-green-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 truncate">{admin.name}</div>
                <div className="text-xs text-slate-500 truncate">{admin.email}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2"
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
                MM Mart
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
              className="h-10 px-3.5 sm:px-4 rounded-lg border border-green-900 bg-white text-green-900 text-xs sm:text-sm font-semibold hover:bg-green-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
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
              className="h-10 px-3.5 sm:px-4 rounded-lg bg-green-900 text-white text-xs sm:text-sm font-semibold hover:bg-green-800 active:bg-green-950 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900 focus-visible:ring-offset-2"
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

          {activeSection === 'overview' && (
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
                      <span>Above 18 Years</span>
                      <UserCheck className="h-4 w-4 text-green-900" aria-hidden="true" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2.5">
                      <span className="text-3xl font-bold text-slate-900 font-mono tabular-nums">
                        {stats.above18}
                      </span>
                      <span className="text-xs font-semibold text-green-900 font-mono tabular-nums">
                        {above18Percent}%
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Adult customer segment</p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>Below 18 Years</span>
                      <Users className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2.5">
                      <span className="text-3xl font-bold text-slate-900 font-mono tabular-nums">
                        {stats.below18}
                      </span>
                      <span className="text-xs font-semibold text-amber-700 font-mono tabular-nums">
                        {below18Percent}%
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Minor customer segment</p>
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
                  {allCustomers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveSection('customers')}
                      className="text-xs font-semibold text-green-900 hover:underline underline-offset-2 whitespace-nowrap shrink-0"
                    >
                      View Full Directory
                    </button>
                  )}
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
                            {customer.fullName}
                          </button>
                          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-xs text-slate-600 tabular-nums hidden sm:inline">
                            {customer.contactNumber}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs shrink-0">
                          <span
                            className={`font-semibold ${
                              customer.ageCategory === 'above_18'
                                ? 'text-green-900'
                                : 'text-amber-700'
                            }`}
                          >
                            {formatAgeCategoryLabel(customer.ageCategory)}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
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

              {/* Search, Filter & Full Customer Table */}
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
                      className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                      role="group"
                      aria-label="Filter by age category"
                    >
                      {(
                        [
                          { id: 'all', label: `All (${stats.total})` },
                          { id: 'above_18', label: `Above 18 (${stats.above18})` },
                          { id: 'below_18', label: `Below 18 (${stats.below18})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAgeFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                            ageFilter === tab.id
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
                  onView={(customer) => setDetailCustomer(customer)}
                  onEdit={(customer) => {
                    setEditingCustomer(customer);
                    setFormModalMode('edit');
                  }}
                  onDelete={(customer) => setDeleteTarget(customer)}
                  onAddNew={() => {
                    setEditingCustomer(null);
                    setFormModalMode('create');
                  }}
                  onClearFilter={() => {
                    setSearchTerm('');
                    setAgeFilter('all');
                  }}
                />
              </section>
            </>
          )}

          {activeSection === 'customers' && (
            <section aria-label="Full customer directory" className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="relative flex-1 max-w-lg">
                  <Search
                    className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search customer by name, contact number, or customer ID..."
                    aria-label="Search customers by name or mobile number"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div
                    className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
                    role="group"
                    aria-label="Filter by age category"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${stats.total})` },
                        { id: 'above_18', label: `Above 18 (${stats.above18})` },
                        { id: 'below_18', label: `Below 18 (${stats.below18})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setAgeFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          ageFilter === tab.id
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
                      setAgeFilter('all');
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
                onView={(customer) => setDetailCustomer(customer)}
                onEdit={(customer) => {
                  setEditingCustomer(customer);
                  setFormModalMode('edit');
                }}
                onDelete={(customer) => setDeleteTarget(customer)}
                onAddNew={() => {
                  setEditingCustomer(null);
                  setFormModalMode('create');
                }}
                onClearFilter={() => {
                  setSearchTerm('');
                  setAgeFilter('all');
                }}
              />
            </section>
          )}

          {activeSection === 'register' && (
            <section
              aria-label="Customer registration form"
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
                <div className="mb-6 pb-4 border-b border-slate-100">
                  <h2 className="text-xl font-bold text-slate-900">
                    New Customer Registration
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Enter customer details below. Duplicate contact numbers are automatically prevented.
                  </p>
                </div>

                <CustomerForm
                  mode="create"
                  existingPhones={existingPhones}
                  onSubmit={handleCreateCustomer}
                  submitLabel="Register Customer"
                />
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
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
                            {c.fullName}
                          </button>
                          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                            {c.contactNumber} · {formatAgeCategoryLabel(c.ageCategory)}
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
        onSubmit={formModalMode === 'edit' ? handleUpdateCustomer : handleCreateCustomer}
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
        above18Count={stats.above18}
        below18Count={stats.below18}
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
