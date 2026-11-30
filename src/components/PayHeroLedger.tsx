import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Unlock,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  dispatchRemoteCommand,
  recordManualPayment,
} from '../services/firestoreService';
import {
  formatKES,
  formatTimestampMs,
  resolveFirestoreTimeMs,
} from '../lib/format';
import type {
  ConfirmedPaymentEntitlement,
  DeviceRecord,
  PaymentRecord,
  StaffRole,
} from '../types/z3x';
import { PaymentStatusLabel } from './StatusLabel';
import { CountdownTimer } from './CountdownTimer';

interface PayHeroLedgerProps {
  devices: DeviceRecord[];
  payments: PaymentRecord[];
  payheroConfigured: boolean;
  userId: string | null;
  actorEmail: string;
  actorRole: StaffRole;
  pendingWebhooksCount: number;
  onSyncPendingWebhooks: () => void;
  confirmedPaymentsByDeviceId: Record<string, ConfirmedPaymentEntitlement>;
  onMarkConfirmedPayment: (entitlement: ConfirmedPaymentEntitlement) => void;
  onClearConfirmedPayment: (deviceId: string) => void;
}

interface VerifiedStatusResult {
  state: 'SUCCESS' | 'FAILED' | 'QUEUED';
  paid: boolean;
  failed: boolean;
  amountKes: number;
  externalReference: string;
  receipt: string;
  errorMessage?: string;
  rawJson: string;
}

interface PendingStkPoll {
  reference: string;
  deviceId: string;
  contractId: string;
  expectedAmountCents: number;
  startedAtMs: number;
}

interface UnlockedConfirmation {
  deviceId: string;
  contractId: string;
  customerName: string;
  lockAtEpochMs: number;
  unlockDurationHours: number;
  fcmNote: string;
}

function computeUnlockHours(
  paidAmountCents: number,
  dailyInstallmentCents: number,
): number {
  if (dailyInstallmentCents > 0 && paidAmountCents > 0) {
    return (
      Math.round((paidAmountCents / dailyInstallmentCents) * 24 * 100) / 100
    );
  }
  return 24;
}

export function PayHeroLedger({
  devices,
  payments,
  payheroConfigured,
  userId,
  actorEmail,
  actorRole,
  pendingWebhooksCount,
  onSyncPendingWebhooks,
  confirmedPaymentsByDeviceId,
  onMarkConfirmedPayment,
  onClearConfirmedPayment,
}: PayHeroLedgerProps) {
  const [selectedDeviceId, setSelectedDeviceId] = useState(
    devices[0]?.id || '',
  );
  const [stkPhone, setStkPhone] = useState(devices[0]?.customerPhone || '+2547');
  const [stkAmountKes, setStkAmountKes] = useState(
    devices[0]
      ? String(Math.max(1, Math.round(devices[0].dailyInstallmentCents / 100)))
      : '20',
  );
  const [stkBusy, setStkBusy] = useState(false);
  const [stkResult, setStkResult] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [pendingPoll, setPendingPoll] = useState<PendingStkPoll | null>(null);
  const [pollElapsedSec, setPollElapsedSec] = useState(0);
  const [pollFailureText, setPollFailureText] = useState<string | null>(null);

  const [unlockBusyDeviceId, setUnlockBusyDeviceId] = useState<string | null>(
    null,
  );
  const [unlockedConfirmation, setUnlockedConfirmation] =
    useState<UnlockedConfirmation | null>(null);

  const [lookupRef, setLookupRef] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [verifiedResult, setVerifiedResult] =
    useState<VerifiedStatusResult | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const paymentsRef = useRef(payments);
  paymentsRef.current = payments;

  const selectedDevice =
    devices.find((d) => d.id === selectedDeviceId) || devices[0];

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/payhero/webhook`
      : '/api/payhero/webhook';

  const handleDeviceChange = (id: string) => {
    setSelectedDeviceId(id);
    const dev = devices.find((d) => d.id === id);
    if (dev) {
      setStkPhone(dev.customerPhone);
      setStkAmountKes(
        String(Math.max(1, Math.round(dev.dailyInstallmentCents / 100))),
      );
    }
  };

  const finalizeConfirmedPayment = async (params: {
    device: DeviceRecord;
    amountCents: number;
    receipt: string;
  }) => {
    if (!userId) return;
    const alreadyRecorded = paymentsRef.current.some(
      (p) =>
        p.deviceId === params.device.id &&
        (p.referenceCode === params.receipt ||
          p.mpesaTransId === params.receipt),
    );
    if (!alreadyRecorded) {
      await recordManualPayment({
        userId,
        device: params.device,
        amountCents: params.amountCents,
        referenceCode: params.receipt,
        channel: 'PAYHERO_C2B',
        mpesaTransId: params.receipt,
        mpesaMsisdn: params.device.customerPhone,
        actorEmail,
        actorRole,
        preserveLockState: true,
      });
    }
    onMarkConfirmedPayment({
      deviceId: params.device.id,
      amountCents: params.amountCents,
      receipt: params.receipt,
      confirmedAtMs: Date.now(),
    });
  };

  const checkPendingStkOnce = async (poll: PendingStkPoll) => {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) return;

    const res = await fetch(
      `/api/payhero/transaction-status?reference=${encodeURIComponent(poll.reference)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const data = (await res.json()) as {
      state?: 'SUCCESS' | 'FAILED' | 'QUEUED';
      paid?: boolean;
      failed?: boolean;
      amountKes?: number;
      receipt?: string;
      errorMessage?: string;
      status?: Record<string, unknown>;
    };

    const st = data.status || {};
    const statusStr = String(st.status || st.Status || '').toUpperCase();
    const isPaid =
      Boolean(data.paid) ||
      data.state === 'SUCCESS' ||
      statusStr === 'SUCCESS' ||
      statusStr === 'COMPLETED';
    const isFailed =
      Boolean(data.failed) ||
      data.state === 'FAILED' ||
      statusStr === 'FAILED' ||
      statusStr === 'CANCELLED' ||
      statusStr === 'REJECTED';

    if (isPaid) {
      const targetDevice =
        devicesRef.current.find((d) => d.id === poll.deviceId) ||
        devicesRef.current.find(
          (d) =>
            d.contractId.trim().toLowerCase() ===
            poll.contractId.trim().toLowerCase(),
        );
      const confirmedCents =
        data.amountKes && data.amountKes > 0
          ? Math.round(data.amountKes * 100)
          : poll.expectedAmountCents;
      const receipt =
        data.receipt ||
        String(st.provider_reference || st.MpesaReceiptNumber || poll.reference);

      setPendingPoll(null);
      setPollFailureText(null);

      if (targetDevice) {
        await finalizeConfirmedPayment({
          device: targetDevice,
          amountCents: confirmedCents,
          receipt,
        });
        setStkResult({
          type: 'success',
          text: `Payment confirmed (${formatKES(confirmedCents)}, Receipt: ${receipt}). Click "Unlock Phone" below to dispatch the unlock command and start the countdown.`,
        });
      }
      return;
    }

    if (isFailed) {
      setPendingPoll(null);
      const reason =
        data.errorMessage ||
        'M-Pesa STK payment failed or was cancelled by the customer.';
      setPollFailureText(reason);
      setStkResult({
        type: 'error',
        text: `Payment failed: ${reason}`,
      });
    }
  };

  useEffect(() => {
    if (!pendingPoll) {
      setPollElapsedSec(0);
      return;
    }

    const tickId = setInterval(() => {
      const elapsed = Math.floor((Date.now() - pendingPoll.startedAtMs) / 1000);
      setPollElapsedSec(elapsed);
      if (elapsed >= 120) {
        setPendingPoll(null);
        setPollFailureText(
          'Timed out waiting 120s for M-Pesa confirmation. You can still verify the reference below.',
        );
      }
    }, 1000);

    const pollId = setInterval(() => {
      void checkPendingStkOnce(pendingPoll);
      onSyncPendingWebhooks();
    }, 3000);

    return () => {
      clearInterval(tickId);
      clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPoll?.reference, pendingPoll?.startedAtMs]);

  const handleStkPush = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) {
      setStkResult({
        type: 'error',
        text: 'Select an enrolled device first.',
      });
      return;
    }

    const kes = Number.parseFloat(stkAmountKes);
    if (!Number.isFinite(kes) || kes < 1) {
      setStkResult({ type: 'error', text: 'Enter a valid KES amount >= 1.' });
      return;
    }

    const amountCents = Math.round(kes * 100);
    setStkBusy(true);
    setStkResult(null);
    setPollFailureText(null);
    setUnlockedConfirmation(null);

    try {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in required to send STK Push.');

      const res = await fetch('/api/payhero/stk-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phoneNumber: stkPhone.trim(),
          contractId: selectedDevice.contractId,
          customerName: selectedDevice.customerName,
          amountCents,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        payhero?: {
          reference?: string;
          CheckoutRequestID?: string;
          checkout_request_id?: string;
        };
      };
      if (!res.ok) {
        throw new Error(json.error || 'PayHero STK Push request failed.');
      }

      const ref =
        json.payhero?.reference ||
        json.payhero?.CheckoutRequestID ||
        json.payhero?.checkout_request_id ||
        '';
      if (ref) {
        setLookupRef(ref);
        setPendingPoll({
          reference: ref,
          deviceId: selectedDevice.id,
          contractId: selectedDevice.contractId,
          expectedAmountCents: amountCents,
          startedAtMs: Date.now(),
        });
        setStkResult({
          type: 'success',
          text: `STK Push sent to ${stkPhone.trim()} for ${formatKES(amountCents)}. Waiting for customer M-Pesa PIN confirmation (Ref: ${ref})...`,
        });
      } else {
        setStkResult({
          type: 'success',
          text: `STK Push initiated for ${selectedDevice.contractId} (${formatKES(amountCents)}). Waiting for webhook confirmation.`,
        });
      }
    } catch (err) {
      setStkResult({
        type: 'error',
        text: err instanceof Error ? err.message : 'STK Push failed.',
      });
    } finally {
      setStkBusy(false);
    }
  };

  const handleUnlockConfirmedDevice = async (
    entitlement: ConfirmedPaymentEntitlement,
  ) => {
    if (!userId) return;
    const targetDevice = devices.find((d) => d.id === entitlement.deviceId);
    if (!targetDevice) return;

    setUnlockBusyDeviceId(targetDevice.id);
    setStkResult(null);
    try {
      const res = await dispatchRemoteCommand({
        userId,
        device: targetDevice,
        commandType: 'UNLOCK',
        paidAmountCents: entitlement.amountCents,
        actorEmail,
        actorRole,
      });
      onClearConfirmedPayment(targetDevice.id);
      const lockAt =
        res.lockAtEpochMs ||
        Date.now() +
          Math.round(
            computeUnlockHours(
              entitlement.amountCents,
              targetDevice.dailyInstallmentCents,
            ) *
              3600 *
              1000,
          );
      const hours =
        res.unlockDurationHours ||
        computeUnlockHours(
          entitlement.amountCents,
          targetDevice.dailyInstallmentCents,
        );

      setUnlockedConfirmation({
        deviceId: targetDevice.id,
        contractId: targetDevice.contractId,
        customerName: targetDevice.customerName,
        lockAtEpochMs: lockAt,
        unlockDurationHours: hours,
        fcmNote: res.fcmNote,
      });
      setStkResult({
        type: 'success',
        text: `Phone is Unlocked (${targetDevice.customerName} · ${targetDevice.contractId}). ${hours}h offline-enforced countdown started.`,
      });
    } catch (err) {
      setStkResult({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Failed to unlock device.',
      });
    } finally {
      setUnlockBusyDeviceId(null);
    }
  };

  const handleLookupStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!lookupRef.trim()) return;
    setLookupBusy(true);
    setVerifiedResult(null);
    try {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in required to check status.');
      const res = await fetch(
        `/api/payhero/transaction-status?reference=${encodeURIComponent(lookupRef.trim())}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const data = (await res.json()) as {
        state?: 'SUCCESS' | 'FAILED' | 'QUEUED';
        paid?: boolean;
        failed?: boolean;
        amountKes?: number;
        externalReference?: string;
        receipt?: string;
        errorMessage?: string;
        status?: Record<string, unknown>;
      };
      const st = data.status || {};
      const statusStr = String(st.status || st.Status || '').toUpperCase();
      const paid =
        Boolean(data.paid) ||
        statusStr === 'SUCCESS' ||
        statusStr === 'COMPLETED';
      const failed =
        Boolean(data.failed) ||
        statusStr === 'FAILED' ||
        statusStr === 'CANCELLED';
      setVerifiedResult({
        state: paid ? 'SUCCESS' : failed ? 'FAILED' : 'QUEUED',
        paid,
        failed,
        amountKes: data.amountKes ?? Number(st.amount ?? st.Amount ?? 0),
        externalReference:
          data.externalReference ||
          String(st.external_reference || st.ExternalReference || ''),
        receipt:
          data.receipt ||
          String(
            st.provider_reference ||
              st.MpesaReceiptNumber ||
              st.reference ||
              lookupRef.trim(),
          ),
        errorMessage: data.errorMessage,
        rawJson: JSON.stringify(data, null, 2),
      });
    } catch (err) {
      setVerifiedResult({
        state: 'FAILED',
        paid: false,
        failed: true,
        amountKes: 0,
        externalReference: '',
        receipt: '',
        errorMessage: err instanceof Error ? err.message : 'Lookup failed',
        rawJson: JSON.stringify(
          { error: err instanceof Error ? err.message : 'Lookup failed' },
          null,
          2,
        ),
      });
    } finally {
      setLookupBusy(false);
    }
  };

  const handleReconcileVerified = async () => {
    if (!userId || !verifiedResult?.paid) return;
    const targetDevice =
      devices.find(
        (d) =>
          d.contractId.trim().toLowerCase() ===
          verifiedResult.externalReference.trim().toLowerCase(),
      ) || selectedDevice;
    if (!targetDevice) return;

    setReconcileBusy(true);
    try {
      const amountCents =
        verifiedResult.amountKes > 0
          ? Math.round(verifiedResult.amountKes * 100)
          : targetDevice.dailyInstallmentCents;
      await finalizeConfirmedPayment({
        device: targetDevice,
        amountCents,
        receipt: verifiedResult.receipt,
      });
      setStkResult({
        type: 'success',
        text: `Recorded confirmed payment ${formatKES(amountCents)} (${verifiedResult.receipt}) for ${targetDevice.contractId}. Click "Unlock Phone" to dispatch unlock and start countdown.`,
      });
      setVerifiedResult(null);
    } catch (err) {
      setStkResult({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reconciliation failed.',
      });
    } finally {
      setReconcileBusy(false);
    }
  };

  const confirmedEntries = Object.values(confirmedPaymentsByDeviceId);

  return (
    <div className="space-y-6">
      {/* Pending Confirmation Poller + Confirmed Entitlements Banner */}
      {pendingPoll && (
        <div className="bg-[#111827] border border-sky-700/60 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Loader2 className="w-5 h-5 text-sky-400 animate-spin shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-100">
                Waiting for M-Pesa PIN Confirmation ({pendingPoll.contractId})
              </div>
              <div className="text-xs text-slate-300 font-mono tabular-nums">
                Amount: {formatKES(pendingPoll.expectedAmountCents)} · Ref:{' '}
                {pendingPoll.reference} · Elapsed: {pollElapsedSec}s / 120s
              </div>
              <div className="text-xs text-slate-400">
                Polling PayHero Kenya every 3s. The Unlock button will appear automatically once payment succeeds.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void checkPendingStkOnce(pendingPoll)}
              className="px-3 py-2 text-xs font-medium bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-200 rounded-lg min-h-[38px]"
            >
              Check Now
            </button>
            <button
              type="button"
              onClick={() => setPendingPoll(null)}
              className="px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-lg min-h-[38px]"
            >
              Stop Waiting
            </button>
          </div>
        </div>
      )}

      {pollFailureText && !pendingPoll && (
        <div className="bg-red-950/40 border border-red-800/60 rounded-xl p-4 flex items-start gap-3 text-xs text-red-200">
          <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-red-100">
              STK Payment Not Confirmed
            </div>
            <div className="mt-0.5">{pollFailureText}</div>
          </div>
        </div>
      )}

      {confirmedEntries.map((entitlement) => {
        const dev = devices.find((d) => d.id === entitlement.deviceId);
        if (!dev) return null;
        const hours = computeUnlockHours(
          entitlement.amountCents,
          dev.dailyInstallmentCents,
        );
        const dailyKes = formatKES(dev.dailyInstallmentCents);
        const paidKes = formatKES(entitlement.amountCents);
        const busy = unlockBusyDeviceId === dev.id;

        return (
          <div
            key={dev.id}
            className="bg-emerald-950/30 border border-emerald-600/60 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Payment Confirmed for {dev.customerName} ({dev.contractId})
                </span>
              </div>
              <div className="text-xs text-slate-200 font-mono tabular-nums">
                Paid: {paidKes} · Daily Rate: {dailyKes} · Receipt:{' '}
                {entitlement.receipt}
              </div>
              <div className="text-xs text-emerald-200/90 font-mono tabular-nums">
                Unlock Calculation: ({paidKes} / {dailyKes}) × 24h ={' '}
                <strong>{hours} hours</strong> (offline lock timestamp included in policy)
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUnlockConfirmedDevice(entitlement)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[44px]"
            >
              <Unlock className="w-4 h-4" />
              {busy
                ? 'Unlocking Phone...'
                : `Unlock Phone & Start ${hours}h Countdown`}
            </button>
          </div>
        );
      })}

      {unlockedConfirmation && (
        <div className="bg-[#111827] border border-emerald-700/60 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Phone is Unlocked — {unlockedConfirmation.customerName} (
                {unlockedConfirmation.contractId})
              </span>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Duration: {unlockedConfirmation.unlockDurationHours}h ·{' '}
              {unlockedConfirmation.fcmNote}
            </span>
          </div>
          <CountdownTimer targetEpochMs={unlockedConfirmation.lockAtEpochMs} />
        </div>
      )}

      {/* Top 2-Column PayHero Action Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* STK Push Form */}
        <form
          onSubmit={(e) => void handleStkPush(e)}
          className="lg:col-span-7 bg-[#111827] border border-slate-800/80 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Trigger M-Pesa C2B STK Push (PayHero Kenya v2)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Waits for payment confirmation before showing the Unlock command &amp; offline-lock countdown.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  setStkResult(null);
                  try {
                    const token = await auth?.currentUser?.getIdToken();
                    if (!token) throw new Error('Sign in required.');
                    const res = await fetch('/api/payhero/channels', {
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    const json = (await res.json()) as {
                      error?: string;
                      configuredChannelId?: number | null;
                      channels?: unknown;
                    };
                    if (!res.ok) throw new Error(json.error || 'Lookup failed');
                    setStkResult({
                      type: 'success',
                      text: `Configured Channel ${json.configuredChannelId ?? 'none'}. Active channels: ${JSON.stringify(json.channels).slice(0, 220)}`,
                    });
                  } catch (err) {
                    setStkResult({
                      type: 'error',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'Failed to load PayHero channels.',
                    });
                  }
                }}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 underline underline-offset-2"
              >
                Check Channels
              </button>
              <span
                className={`text-xs font-mono font-medium ${
                  payheroConfigured ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {payheroConfigured ? 'API Configured' : 'Env Secrets Pending'}
              </span>
            </div>
          </div>

          {stkResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                stkResult.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : 'bg-red-950/40 border-red-800/60 text-red-200'
              }`}
            >
              {stkResult.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <span>{stkResult.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">
                Target Financed Device & Contract
              </label>
              <select
                value={selectedDevice?.id || ''}
                onChange={(e) => handleDeviceChange(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 min-h-[42px]"
              >
                {devices.length === 0 ? (
                  <option value="">No enrolled devices loaded</option>
                ) : (
                  devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.customerName} — {d.contractId} ({d.deviceName} · Daily{' '}
                      {formatKES(d.dailyInstallmentCents)})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">
                M-Pesa Phone Number
              </label>
              <input
                type="tel"
                required
                value={stkPhone}
                onChange={(e) => setStkPhone(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono text-slate-100 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Amount (KES)
              </label>
              <input
                type="number"
                min={1}
                required
                value={stkAmountKes}
                onChange={(e) => setStkAmountKes(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono tabular-nums text-slate-100 min-h-[42px]"
              />
            </div>
          </div>

          {selectedDevice && Number.parseFloat(stkAmountKes) > 0 && (
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                Entitlement after confirmation:{' '}
                <strong className="text-slate-200">
                  {computeUnlockHours(
                    Math.round(Number.parseFloat(stkAmountKes) * 100),
                    selectedDevice.dailyInstallmentCents,
                  )}
                  h
                </strong>{' '}
                unlocked window (KES {stkAmountKes} /{' '}
                {formatKES(selectedDevice.dailyInstallmentCents)} × 24h)
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={stkBusy || Boolean(pendingPoll) || devices.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 min-h-[42px]"
          >
            <Send className="w-4 h-4" />
            {stkBusy
              ? 'Sending STK Push...'
              : pendingPoll
                ? 'Waiting for Confirmation...'
                : 'Send M-Pesa STK & Wait for Confirmation'}
          </button>
        </form>

        {/* Webhook Queue & Status Verification */}
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800/80 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                C2B Webhook Queue & Confirmation
              </h3>
              <button
                type="button"
                onClick={onSyncPendingWebhooks}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 hover:text-emerald-300"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Sync ({pendingWebhooksCount} queued)
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Confirmed PayHero C2B callbacks reconcile into Firestore and surface the Unlock button in the account with the exact offline-lock timestamp.
            </p>
            <div className="flex items-center gap-2 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2">
              <span className="text-xs font-mono text-slate-300 truncate flex-1">
                {webhookUrl}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(webhookUrl);
                  setCopiedWebhook(true);
                  setTimeout(() => setCopiedWebhook(false), 1800);
                }}
                className="text-slate-400 hover:text-slate-100 p-1"
                aria-label="Copy webhook URL"
              >
                {copiedWebhook ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleLookupStatus(e)} className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              Verify Transaction Status & Confirm Payment
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={lookupRef}
                onChange={(e) => setLookupRef(e.target.value)}
                placeholder="PayHero reference or CheckoutID..."
                className="flex-1 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 min-h-[40px]"
              />
              <button
                type="submit"
                disabled={lookupBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-200 min-h-[40px]"
              >
                <Search className="w-3.5 h-3.5" />
                Verify
              </button>
            </div>
            {verifiedResult && (
              <div className="space-y-2 mt-2">
                <div
                  className={`text-xs font-mono font-medium ${
                    verifiedResult.paid
                      ? 'text-emerald-400'
                      : verifiedResult.failed
                        ? 'text-red-400'
                        : 'text-amber-300'
                  }`}
                >
                  Status: {verifiedResult.state}
                  {verifiedResult.errorMessage
                    ? ` — ${verifiedResult.errorMessage}`
                    : ''}
                </div>
                <pre className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-36">
                  {verifiedResult.rawJson}
                </pre>
                {verifiedResult.paid && userId && (
                  <button
                    type="button"
                    disabled={reconcileBusy}
                    onClick={() => void handleReconcileVerified()}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg min-h-[40px]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {reconcileBusy
                      ? 'Confirming...'
                      : 'Confirm Payment & Show Unlock Button'}
                  </button>
                )}
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Live KES Payments Stream */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Live KES Repayment Ledger ({payments.length})
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            All amounts in Kenyan Shillings (KES)
          </span>
        </div>

        {payments.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No KES installment payments recorded yet. Payments received via PayHero C2B or recorded manually will stream here in real time.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400 bg-[#0E1420]">
                  <th className="py-3 px-4">Contract / BillRef</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">M-Pesa Receipt / MSISDN</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount (KES)</th>
                  <th className="py-3 px-4 text-right">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-200">
                      {p.mpesaBillRef || p.deviceId}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-300">
                      {p.channel}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-400">
                      <div>{p.mpesaTransId || p.referenceCode}</div>
                      {p.mpesaMsisdn && (
                        <div className="text-[11px] text-slate-500">
                          {p.mpesaMsisdn}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <PaymentStatusLabel status={p.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                      {formatKES(p.amountCents)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {formatTimestampMs(resolveFirestoreTimeMs(p.createdAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
