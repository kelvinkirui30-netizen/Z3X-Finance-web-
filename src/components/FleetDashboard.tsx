import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  ChevronRight,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { DeviceRecord, LockState } from '../types/z3x';
import {
  formatKES,
  formatRelativeAge,
  isCheckInStale,
} from '../lib/format';
import { LockStateLabel, PaymentStatusLabel } from './StatusLabel';
import { CountdownTimer } from './CountdownTimer';

type FleetFilter =
  | 'ALL'
  | LockState
  | 'STALE_CHECKIN';

interface FleetDashboardProps {
  devices: DeviceRecord[];
  loading: boolean;
  isConnected: boolean;
  isSignedIn: boolean;
  onSelectDevice: (device: DeviceRecord) => void;
  onOpenEnrollment: () => void;
}

export function FleetDashboard({
  devices,
  loading,
  isConnected,
  isSignedIn,
  onSelectDevice,
  onOpenEnrollment,
}: FleetDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FleetFilter>('ALL');

  const kpis = useMemo(() => {
    let totalFinancedCents = 0;
    let totalCollectedCents = 0;
    let activeUnlocked = 0;
    let noticeCount = 0;
    let kioskLocked = 0;
    let releasedCount = 0;
    let staleCount = 0;

    for (const d of devices) {
      totalFinancedCents += d.loanAmountCents || 0;
      totalCollectedCents += d.amountPaidCents || 0;
      if (d.lockState === 'UNLOCKED') activeUnlocked += 1;
      if (d.lockState === 'OVERDUE_NOTICE') noticeCount += 1;
      if (d.lockState === 'KIOSK_LOCKED') kioskLocked += 1;
      if (d.lockState === 'RELEASED') releasedCount += 1;
      if (d.lockState !== 'RELEASED' && isCheckInStale(d.lastCheckInEpochMs)) {
        staleCount += 1;
      }
    }

    const outstandingCents = Math.max(0, totalFinancedCents - totalCollectedCents);
    const collectionRate =
      totalFinancedCents > 0
        ? Math.round((totalCollectedCents / totalFinancedCents) * 100)
        : 0;

    return {
      totalFinancedCents,
      totalCollectedCents,
      outstandingCents,
      collectionRate,
      activeUnlocked,
      noticeCount,
      kioskLocked,
      releasedCount,
      staleCount,
    };
  }, [devices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === 'STALE_CHECKIN') {
        if (d.lockState === 'RELEASED' || !isCheckInStale(d.lastCheckInEpochMs)) {
          return false;
        }
      } else if (filter !== 'ALL' && d.lockState !== filter) {
        return false;
      }

      if (!q) return true;
      return (
        d.customerName.toLowerCase().includes(q) ||
        d.contractId.toLowerCase().includes(q) ||
        d.deviceName.toLowerCase().includes(q) ||
        d.imeiLast4.toLowerCase().includes(q) ||
        d.customerPhone.toLowerCase().includes(q)
      );
    });
  }, [devices, filter, searchQuery]);

  const filterTabs: { id: FleetFilter; label: string; count: number }[] = [
    { id: 'ALL', label: 'All Devices', count: devices.length },
    { id: 'UNLOCKED', label: 'Unlocked', count: kpis.activeUnlocked },
    { id: 'OVERDUE_NOTICE', label: 'Overdue Notice', count: kpis.noticeCount },
    { id: 'KIOSK_LOCKED', label: 'Kiosk Locked', count: kpis.kioskLocked },
    { id: 'STALE_CHECKIN', label: 'Stale >24h', count: kpis.staleCount },
    { id: 'RELEASED', label: 'Released', count: kpis.releasedCount },
  ];

  return (
    <div className="space-y-6">
      {/* 4-Column Full-Width KPI Strip */}
      <section
        aria-label="Fleet financial and enforcement summary"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">
            Total Financed Portfolio
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-100 font-mono tabular-nums tracking-tight">
            {formatKES(kpis.totalFinancedCents)}
          </div>
          <div className="mt-2 text-xs text-slate-400 flex items-center gap-2">
            <span>{devices.length} enrolled phones</span>
            <span aria-hidden="true">·</span>
            <span>{kpis.releasedCount} released</span>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">
            Collected Repayments
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-400 font-mono tabular-nums tracking-tight">
            {formatKES(kpis.totalCollectedCents)}
          </div>
          <div className="mt-2 text-xs text-slate-400 flex items-center gap-2">
            <span className="font-mono tabular-nums text-emerald-300">
              {kpis.collectionRate}% recovery rate
            </span>
            <span aria-hidden="true">·</span>
            <span>KES C2B ledger</span>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">
            Outstanding Balance
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-100 font-mono tabular-nums tracking-tight">
            {formatKES(kpis.outstandingCents)}
          </div>
          <div className="mt-2 text-xs text-slate-400 flex items-center gap-2">
            <span>{kpis.activeUnlocked} unlocked active</span>
            <span aria-hidden="true">·</span>
            <span>{kpis.noticeCount} warned</span>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">
            Enforcement & Check-In Alerts
          </div>
          <div className="mt-2 text-2xl font-semibold text-amber-400 font-mono tabular-nums tracking-tight">
            {kpis.kioskLocked} Locked / {kpis.staleCount} Stale
          </div>
          <div className="mt-2 text-xs text-slate-400 flex items-center gap-2">
            <span>{kpis.kioskLocked} in Kiosk Lockout</span>
            <span aria-hidden="true">·</span>
            <span>{kpis.staleCount} offline &gt;24h</span>
          </div>
        </div>
      </section>

      {/* Search & Filter Toolbar */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, contract ID, model, or IMEI last 4..."
              className="w-full pl-10 pr-4 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 min-h-[42px]"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter devices by enforcement status"
            className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800/80 rounded-lg"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                    active
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}{' '}
                  <span className="font-mono tabular-nums text-slate-500 ml-1">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fleet Table States */}
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-12 bg-slate-800/40 rounded-lg animate-pulse"
              />
            ))}
          </div>
        ) : !isConnected || !isSignedIn ? (
          <div className="p-10 text-center max-w-xl mx-auto space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-800/70 border border-slate-700/60 flex items-center justify-center mx-auto text-slate-300">
              <Smartphone className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-slate-100">
              {!isConnected
                ? 'Firebase Web SDK Credentials Pending'
                : 'Sign In to Load Financed Fleet'}
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              {!isConnected
                ? 'Once VITE_FIREBASE_API_KEY and VITE_FIREBASE_APP_ID for project gen-lang-client-0267178784 are configured, real-time devices from database ai-studio-android-finguard-0746e32b-9a7a-4178-9a25-4a218c179128 will stream here. You can still generate Z3X1 pairing tokens and Enterprise QR codes now in Enrollment Studio.'
                : 'Authenticate with Google Sign-In in the top bar to stream your tenant fleet from Firestore.'}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenEnrollment}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors min-h-[42px]"
              >
                <Plus className="w-4 h-4" />
                Open Enrollment Studio
              </button>
            </div>
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="p-10 text-center max-w-lg mx-auto space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-800/70 border border-slate-700/60 flex items-center justify-center mx-auto text-slate-300">
              <Smartphone className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-slate-100">
              {devices.length === 0
                ? 'No Financed Devices Enrolled Yet'
                : 'No Devices Match Your Filter'}
            </h3>
            <p className="text-sm text-slate-400">
              {devices.length === 0
                ? 'Create a financing contract in Enrollment Studio to generate a Z3X1 pairing token and Enterprise Hello-Screen QR code.'
                : 'Adjust your search query or clear the status filter to see all enrolled devices.'}
            </p>
            {devices.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenEnrollment}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors min-h-[42px]"
                >
                  <Plus className="w-4 h-4" />
                  Enroll First Device
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400 bg-[#0E1420]">
                  <th className="py-3 px-4">Customer & Device</th>
                  <th className="py-3 px-4">Contract / IMEI</th>
                  <th className="py-3 px-4">Lock State</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4 text-right">Paid / Loan (KES)</th>
                  <th className="py-3 px-4">Telemetry & Check-In</th>
                  <th className="py-3 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {filteredDevices.map((device) => {
                  const pct =
                    device.loanAmountCents > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (device.amountPaidCents / device.loanAmountCents) *
                              100,
                          ),
                        )
                      : 0;
                  const stale =
                    device.lockState !== 'RELEASED' &&
                    isCheckInStale(device.lastCheckInEpochMs);

                  return (
                    <tr
                      key={device.id}
                      onClick={() => onSelectDevice(device)}
                      className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-100">
                          {device.customerName}
                        </div>
                        <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                          <span>{device.deviceName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {device.customerPhone}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-mono text-xs text-slate-200 tabular-nums">
                          {device.contractId}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          IMEI *{device.imeiLast4}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <LockStateLabel state={device.lockState} />
                        <div className="mt-1 text-xs text-slate-500 flex items-center gap-1">
                          {device.deviceOwnerActive ? (
                            <>
                              <Shield className="w-3 h-3 text-emerald-500" />
                              <span>DPC Active</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3 h-3 text-amber-400" />
                              <span>DPC Pending</span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <PaymentStatusLabel status={device.paymentStatus} />
                        <div className="mt-1.5 w-28 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <div className="text-slate-100 font-medium">
                          {formatKES(device.amountPaidCents)}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          of {formatKES(device.loanAmountCents)} ({pct}%)
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
                          <span className="inline-flex items-center gap-1">
                            <Battery className="w-3.5 h-3.5 text-slate-400" />
                            {device.batteryPct}%
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Wifi className="w-3.5 h-3.5" />
                            {device.networkType || 'N/A'}
                          </span>
                        </div>
                        <div
                          className={`mt-1 text-xs flex items-center gap-1 ${
                            stale ? 'text-amber-400' : 'text-slate-400'
                          }`}
                        >
                          {stale && <AlertTriangle className="w-3 h-3 shrink-0" />}
                          <span>{formatRelativeAge(device.lastCheckInEpochMs)}</span>
                        </div>
                        {device.lockState === 'UNLOCKED' &&
                          device.nextDueDateEpochMs > 0 && (
                            <div className="mt-1">
                              <CountdownTimer
                                targetEpochMs={device.nextDueDateEpochMs}
                                compact
                              />
                            </div>
                          )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDevice(device);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-700 border border-slate-700/70 rounded-lg transition-colors min-h-[38px]"
                        >
                          Control
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
