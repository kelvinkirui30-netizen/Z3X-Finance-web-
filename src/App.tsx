import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertTriangle,
  CreditCard,
  LogIn,
  LogOut,
  Menu,
  Plus,
  QrCode,
  Shield,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import {
  auth,
  isFirebaseConfigured,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  subscribeAllTenantPayments,
  subscribeAuditLogs,
  subscribeDevices,
  subscribePairingCodes,
  subscribeStaff,
} from './services/firestoreService';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  SUPER_ADMIN_EMAILS,
  type AuditLogRecord,
  type ConfirmedPaymentEntitlement,
  type DeviceRecord,
  type PairingCodeRecord,
  type PaymentRecord,
  type StaffRecord,
  type StaffRole,
} from './types/z3x';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FleetDashboard } from './components/FleetDashboard';
import { DeviceControlDrawer } from './components/DeviceControlDrawer';
import { EnrollmentStudio } from './components/EnrollmentStudio';
import { PayHeroLedger } from './components/PayHeroLedger';
import { StaffAndAudit } from './components/StaffAndAudit';

type PortalView = 'FLEET' | 'ENROLLMENT' | 'PAYHERO' | 'STAFF_AUDIT';

const NAV_ITEMS: {
  id: PortalView;
  label: string;
  icon: typeof Smartphone;
}[] = [
  { id: 'FLEET', label: 'Fleet Overview', icon: Smartphone },
  { id: 'ENROLLMENT', label: 'Enrollment Studio', icon: QrCode },
  { id: 'PAYHERO', label: 'PayHero & KES', icon: CreditCard },
  { id: 'STAFF_AUDIT', label: 'Staff & Audit', icon: Users },
];

function PortalWorkspace() {
  const [activeView, setActiveView] = useState<PortalView>('FLEET');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [pairingCodes, setPairingCodes] = useState<PairingCodeRecord[]>([]);
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  const [payheroConfigured, setPayheroConfigured] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/config/status')
      .then((r) => r.json())
      .then((data: { payheroConfigured?: boolean }) => {
        setPayheroConfigured(Boolean(data.payheroConfigured));
      })
      .catch(() => {
        setPayheroConfigured(false);
      });
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isFirebaseConfigured) {
      setDevices([]);
      setPayments([]);
      setPairingCodes([]);
      setStaff([]);
      setAuditLogs([]);
      setDevicesLoading(false);
      return;
    }

    setDevicesLoading(true);
    setStreamError(null);

    const unsubDevices = subscribeDevices(
      user.uid,
      (items) => {
        setDevices(items);
        setDevicesLoading(false);
      },
      (err) => {
        setStreamError(err.message);
        setDevicesLoading(false);
      },
    );

    const unsubPayments = subscribeAllTenantPayments(
      user.uid,
      setPayments,
      (err) => setStreamError(err.message),
    );

    const unsubPairing = subscribePairingCodes(
      user.uid,
      setPairingCodes,
      (err) => setStreamError(err.message),
    );

    const unsubStaff = subscribeStaff(
      user.uid,
      setStaff,
      (err) => setStreamError(err.message),
    );

    const unsubLogs = subscribeAuditLogs(
      user.uid,
      setAuditLogs,
      (err) => setStreamError(err.message),
    );

    return () => {
      unsubDevices();
      unsubPayments();
      unsubPairing();
      unsubStaff();
      unsubLogs();
    };
  }, [authReady, user]);

  const effectiveRole: StaffRole = useMemo(() => {
    const email = (user?.email || '').toLowerCase();
    if (
      user?.emailVerified &&
      SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === email)
    ) {
      return 'SUPER_ADMIN';
    }
    const matched = staff.find(
      (s) => s.email.toLowerCase() === email && s.active,
    );
    if (matched) return matched.role;
    return 'ADMIN';
  }, [user, staff]);

  const [pendingWebhooksCount, setPendingWebhooksCount] = useState(0);
  const [confirmedPaymentsByDeviceId, setConfirmedPaymentsByDeviceId] =
    useState<Record<string, ConfirmedPaymentEntitlement>>({});

  const markConfirmedPayment = (entitlement: ConfirmedPaymentEntitlement) => {
    setConfirmedPaymentsByDeviceId((prev) => ({
      ...prev,
      [entitlement.deviceId]: entitlement,
    }));
  };

  const clearConfirmedPayment = (deviceId: string) => {
    setConfirmedPaymentsByDeviceId((prev) => {
      if (!prev[deviceId]) return prev;
      const next = { ...prev };
      delete next[deviceId];
      return next;
    });
  };

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) || null,
    [devices, selectedDeviceId],
  );

  const selectedPairingCode = useMemo(() => {
    if (!selectedDevice) return undefined;
    return pairingCodes.find((p) => p.deviceId === selectedDevice.id);
  }, [selectedDevice, pairingCodes]);

  const reconcilePendingWebhooks = async () => {
    if (!user || !devices.length) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payhero/pending-webhooks', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items?: {
          id: string;
          externalReference: string;
          amountCents: number;
          mpesaReceipt: string;
          msisdn: string;
        }[];
      };
      const items = data.items || [];
      setPendingWebhooksCount(items.length);
      if (!items.length) return;

      const ackedIds: string[] = [];
      for (const item of items) {
        const matchedDevice = devices.find(
          (d) =>
            d.contractId.trim().toLowerCase() ===
            item.externalReference.trim().toLowerCase(),
        );
        if (!matchedDevice) continue;

        const alreadyRecorded = payments.some(
          (p) =>
            p.deviceId === matchedDevice.id &&
            (p.referenceCode === item.mpesaReceipt ||
              p.mpesaTransId === item.mpesaReceipt),
        );

        if (!alreadyRecorded) {
          const { recordManualPayment } = await import(
            './services/firestoreService'
          );
          await recordManualPayment({
            userId: user.uid,
            device: matchedDevice,
            amountCents: item.amountCents,
            referenceCode: item.mpesaReceipt,
            channel: 'PAYHERO_C2B',
            mpesaTransId: item.mpesaReceipt,
            mpesaMsisdn: item.msisdn || matchedDevice.customerPhone,
            actorEmail: user.email || 'portal-sync@z3x.local',
            actorRole: effectiveRole,
            preserveLockState: true,
          });
        }
        markConfirmedPayment({
          deviceId: matchedDevice.id,
          amountCents: item.amountCents,
          receipt: item.mpesaReceipt,
          confirmedAtMs: Date.now(),
        });
        ackedIds.push(item.id);
      }

      if (ackedIds.length > 0) {
        await fetch('/api/payhero/pending-webhooks/ack', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ ids: ackedIds }),
        });
        setPendingWebhooksCount((c) => Math.max(0, c - ackedIds.length));
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  const reconcilePendingCheckIns = async () => {
    if (!user || !devices.length) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/devices/pending-checkins', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items?: {
          id: string;
          userId: string;
          deviceId: string;
          batteryPct?: number;
          networkType?: string;
          simState?: string;
          deviceOwnerActive?: boolean;
          publicKeyFingerprint?: string;
          fcmToken?: string;
          receivedAtMs: number;
        }[];
      };
      const items = data.items || [];
      if (!items.length) return;

      const { applyAgentCheckInToDevice } = await import(
        './services/firestoreService'
      );
      const ackedIds: string[] = [];
      for (const item of items) {
        const matchedDevice = devices.find((d) => d.id === item.deviceId);
        if (!matchedDevice) continue;
        if (
          matchedDevice.lockState === 'RELEASED' &&
          effectiveRole !== 'SUPER_ADMIN'
        ) {
          ackedIds.push(item.id);
          continue;
        }
        await applyAgentCheckInToDevice({
          userId: user.uid,
          device: matchedDevice,
          batteryPct: item.batteryPct,
          networkType: item.networkType,
          simState: item.simState,
          deviceOwnerActive: item.deviceOwnerActive,
          publicKeyFingerprint: item.publicKeyFingerprint,
          fcmToken: item.fcmToken,
          receivedAtMs: item.receivedAtMs,
        });
        ackedIds.push(item.id);
      }

      if (ackedIds.length > 0) {
        await fetch('/api/devices/pending-checkins/ack', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ ids: ackedIds }),
        });
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    if (!user || devices.length === 0) return;
    void reconcilePendingWebhooks();
    void reconcilePendingCheckIns();
    const timer = setInterval(() => {
      void reconcilePendingWebhooks();
      void reconcilePendingCheckIns();
    }, 10_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, devices.length, payments.length]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const activeNavLabel =
    NAV_ITEMS.find((i) => i.id === activeView)?.label || 'Fleet Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0E1420] border-r border-slate-800/80">
      <div className="px-5 h-16 border-b border-slate-800/80 flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
          <Shield className="w-4 h-4" />
        </div>
        <span className="font-display font-semibold text-base tracking-tight text-slate-100 whitespace-nowrap">
          Z3X Finance
        </span>
      </div>

      <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap min-h-[42px] ${
                active
                  ? 'bg-slate-800/90 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-emerald-400' : 'text-slate-400'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800/80 space-y-2 text-xs">
        <div className="text-slate-400 font-medium">Target Firebase Project</div>
        <div className="font-mono text-[11px] text-slate-300 truncate">
          {FIREBASE_PROJECT_ID}
        </div>
        <div
          className="font-mono text-[11px] text-slate-500 truncate"
          title={FIRESTORE_DATABASE_ID}
        >
          DB: {FIRESTORE_DATABASE_ID.slice(0, 24)}...
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3.5 right-3 p-2 text-slate-400 hover:text-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800/80 bg-[#0E1420]/90 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">
                Z3X Finance
              </span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-100 truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isFirebaseConfigured &&
              (user ? (
                <div className="flex items-center gap-2.5">
                  <div className="hidden md:block text-right">
                    <div className="text-xs font-medium text-slate-200 max-w-[180px] truncate">
                      {user.email}
                    </div>
                    <div className="text-[11px] font-mono text-emerald-400">
                      {effectiveRole}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap min-h-[40px]"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleSignIn()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap min-h-[40px]"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {authBusy ? 'Signing In...' : 'Google Sign-In'}
                </button>
              ))}

            <button
              type="button"
              onClick={() => setActiveView('ENROLLMENT')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              Enroll Device
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {!isFirebaseConfigured && (
            <div className="bg-[#111827] border border-amber-700/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 leading-relaxed">
                  <strong className="text-slate-100">
                    Firebase Web Connection Pending:
                  </strong>{' '}
                  Set{' '}
                  <span className="font-mono text-amber-300">
                    VITE_FIREBASE_API_KEY
                  </span>{' '}
                  and{' '}
                  <span className="font-mono text-amber-300">
                    VITE_FIREBASE_APP_ID
                  </span>{' '}
                  for project{' '}
                  <span className="font-mono text-slate-200">
                    {FIREBASE_PROJECT_ID}
                  </span>{' '}
                  to enable live Firestore fleet sync and Google Sign-In. Offline{' '}
                  <strong>Enrollment Studio</strong> tools (Z3X1 signed pairing tokens &amp; Enterprise QR generation) are active now.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('ENROLLMENT')}
                className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-100 whitespace-nowrap shrink-0 min-h-[38px]"
              >
                Open Studio
              </button>
            </div>
          )}

          {(authError || streamError) && (
            <div className="bg-red-950/40 border border-red-800/60 rounded-xl p-4 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{authError || streamError}</span>
            </div>
          )}

          {activeView === 'FLEET' && (
            <FleetDashboard
              devices={devices}
              loading={devicesLoading}
              isConnected={isFirebaseConfigured}
              isSignedIn={Boolean(user)}
              onSelectDevice={(d) => setSelectedDeviceId(d.id)}
              onOpenEnrollment={() => setActiveView('ENROLLMENT')}
            />
          )}

          {activeView === 'ENROLLMENT' && (
            <EnrollmentStudio
              userId={user?.uid || null}
              actorEmail={user?.email || 'offline-operator@z3x.local'}
              actorRole={effectiveRole}
              isConnected={isFirebaseConfigured}
              pairingCodes={pairingCodes}
              onEnrolledSuccess={() => {
                // Keep user on Enrollment Studio to scan QR codes immediately
              }}
            />
          )}

          {activeView === 'PAYHERO' && (
            <PayHeroLedger
              devices={devices}
              payments={payments}
              payheroConfigured={payheroConfigured}
              userId={user?.uid || null}
              actorEmail={user?.email || 'portal@z3x.local'}
              actorRole={effectiveRole}
              pendingWebhooksCount={pendingWebhooksCount}
              onSyncPendingWebhooks={() => void reconcilePendingWebhooks()}
              confirmedPaymentsByDeviceId={confirmedPaymentsByDeviceId}
              onMarkConfirmedPayment={markConfirmedPayment}
              onClearConfirmedPayment={clearConfirmedPayment}
            />
          )}

          {activeView === 'STAFF_AUDIT' && (
            <StaffAndAudit
              userId={user?.uid || null}
              actorEmail={user?.email || 'offline-operator@z3x.local'}
              actorRole={effectiveRole}
              staff={staff}
              auditLogs={auditLogs}
            />
          )}
        </main>
      </div>

      {selectedDevice && user && (
        <DeviceControlDrawer
          device={selectedDevice}
          userId={user.uid}
          actorEmail={user.email || 'operator@z3x.local'}
          actorRole={effectiveRole}
          pairingCode={selectedPairingCode}
          confirmedPayment={confirmedPaymentsByDeviceId[selectedDevice.id] || null}
          onMarkConfirmedPayment={markConfirmedPayment}
          onClearConfirmedPayment={() => clearConfirmedPayment(selectedDevice.id)}
          onClose={() => setSelectedDeviceId(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalWorkspace />
    </ErrorBoundary>
  );
}
