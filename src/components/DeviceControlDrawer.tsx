import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  KeyRound,
  Loader2,
  Lock,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlock,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  dispatchRemoteCommand,
  recordManualPayment,
  subscribeDeviceCommands,
  subscribeDevicePayments,
} from '../services/firestoreService';
import {
  formatKES,
  formatTimestampMs,
  resolveFirestoreTimeMs,
} from '../lib/format';
import { getStaffReleaseCode } from '../lib/crypto';
import type {
  CommandRecord,
  CommandType,
  ConfirmedPaymentEntitlement,
  DeviceRecord,
  PairingCodeRecord,
  PaymentRecord,
  StaffRole,
} from '../types/z3x';
import { LockStateLabel, PaymentStatusLabel } from './StatusLabel';
import { CountdownTimer } from './CountdownTimer';

interface DeviceControlDrawerProps {
  device: DeviceRecord;
  userId: string;
  actorEmail: string;
  actorRole: StaffRole;
  pairingCode?: PairingCodeRecord;
  confirmedPayment?: ConfirmedPaymentEntitlement | null;
  onMarkConfirmedPayment?: (entitlement: ConfirmedPaymentEntitlement) => void;
  onClearConfirmedPayment?: () => void;
  onClose: () => void;
}

type DrawerTab = 'CONTROLS' | 'COMMANDS' | 'PAYMENTS';

export function DeviceControlDrawer({
  device,
  userId,
  actorEmail,
  actorRole,
  pairingCode,
  confirmedPayment,
  onMarkConfirmedPayment,
  onClearConfirmedPayment,
  onClose,
}: DeviceControlDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('CONTROLS');
  const [commands, setCommands] = useState<CommandRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [noticeText, setNoticeText] = useState(
    device.noticeMessage ||
      `Your ${device.lenderName} installment is overdue. Pay via M-Pesa using reference ${device.contractId} or call ${device.customerCarePhone}.`,
  );
  const [packageName, setPackageName] = useState<
    'com.dom.manager' | 'com.aistudio.finguarddpc.kqvxmr'
  >('com.dom.manager');
  const [busyCommand, setBusyCommand] = useState<CommandType | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Modals for destructive actions
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [releaseConfirmInput, setReleaseConfirmInput] = useState('');

  // Quick KES payment / STK Push form + waiting-for-confirmation poller
  const [payAmountKes, setPayAmountKes] = useState(
    String(Math.max(1, Math.round(device.dailyInstallmentCents / 100))),
  );
  const [payRef, setPayRef] = useState(`MPESA_${Date.now().toString().slice(-6)}`);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [stkPollingRef, setStkPollingRef] = useState<{
    reference: string;
    expectedAmountCents: number;
    startedAtMs: number;
  } | null>(null);
  const [stkElapsedSec, setStkElapsedSec] = useState(0);
  const [stkFailureReason, setStkFailureReason] = useState<string | null>(null);
  const [localConfirmedPayment, setLocalConfirmedPayment] =
    useState<ConfirmedPaymentEntitlement | null>(null);
  const [unlockedUntilEpochMs, setUnlockedUntilEpochMs] = useState<number | null>(
    null,
  );

  const paymentsRef = useRef(payments);
  paymentsRef.current = payments;

  const effectiveConfirmedPayment = confirmedPayment || localConfirmedPayment;

  useEffect(() => {
    const unsubCmds = subscribeDeviceCommands(userId, device.id, setCommands);
    const unsubPays = subscribeDevicePayments(userId, device.id, setPayments);
    return () => {
      unsubCmds();
      unsubPays();
    };
  }, [userId, device.id]);

  const computeUnlockHours = (paidCents: number) => {
    if (device.dailyInstallmentCents > 0 && paidCents > 0) {
      return (
        Math.round((paidCents / device.dailyInstallmentCents) * 24 * 100) / 100
      );
    }
    return 24;
  };

  const canModifyReleased =
    device.lockState !== 'RELEASED' || actorRole === 'SUPER_ADMIN';
  const canRelease = actorRole === 'SUPER_ADMIN' || actorRole === 'ADMIN';

  const handleDispatch = async (
    commandType: CommandType,
    overridePaidAmountCents?: number,
  ) => {
    if (!canModifyReleased) {
      setFeedback({
        type: 'error',
        text: 'This device is RELEASED. Only SUPER_ADMIN can dispatch further commands.',
      });
      return;
    }

    const parsedKes = Number.parseFloat(payAmountKes);
    const unlockPaidCents =
      commandType === 'UNLOCK'
        ? overridePaidAmountCents ||
          effectiveConfirmedPayment?.amountCents ||
          (Number.isFinite(parsedKes) && parsedKes > 0
            ? Math.round(parsedKes * 100)
            : device.dailyInstallmentCents)
        : undefined;

    setBusyCommand(commandType);
    setFeedback(null);
    try {
      const result = await dispatchRemoteCommand({
        userId,
        device,
        commandType,
        noticeText:
          commandType === 'DISPLAY_NOTICE' || commandType === 'LOCK'
            ? noticeText
            : '',
        actorEmail,
        actorRole,
        packageName,
        paidAmountCents: unlockPaidCents,
      });

      if (commandType === 'UNLOCK') {
        const lockAt =
          result.lockAtEpochMs ||
          Date.now() +
            Math.round(
              computeUnlockHours(unlockPaidCents || device.dailyInstallmentCents) *
                3600 *
                1000,
            );
        const hours =
          result.unlockDurationHours ||
          computeUnlockHours(unlockPaidCents || device.dailyInstallmentCents);
        setUnlockedUntilEpochMs(lockAt);
        setLocalConfirmedPayment(null);
        onClearConfirmedPayment?.();
        setFeedback({
          type: 'success',
          text: `Phone is Unlocked (${result.commandId}). ${hours}h offline-enforced countdown started until ${formatTimestampMs(lockAt)}. ${result.fcmNote}`,
        });
      } else {
        if (commandType === 'LOCK' || commandType === 'RELEASE') {
          setUnlockedUntilEpochMs(null);
        }
        setFeedback({
          type: 'success',
          text: `${commandType} dispatched (${result.commandId}). ${result.fcmNote}`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Failed to dispatch command.',
      });
    } finally {
      setBusyCommand(null);
      setConfirmLockOpen(false);
      setConfirmReleaseOpen(false);
      setReleaseConfirmInput('');
    }
  };

  const checkStkConfirmationOnce = async (poll: {
    reference: string;
    expectedAmountCents: number;
    startedAtMs: number;
  }) => {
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
      const confirmedCents =
        data.amountKes && data.amountKes > 0
          ? Math.round(data.amountKes * 100)
          : poll.expectedAmountCents;
      const receipt =
        data.receipt ||
        String(st.provider_reference || st.MpesaReceiptNumber || poll.reference);

      setStkPollingRef(null);
      setStkFailureReason(null);

      const alreadyRecorded = paymentsRef.current.some(
        (p) =>
          p.referenceCode === receipt || p.mpesaTransId === receipt,
      );
      if (!alreadyRecorded) {
        await recordManualPayment({
          userId,
          device,
          amountCents: confirmedCents,
          referenceCode: receipt,
          channel: 'PAYHERO_C2B',
          mpesaTransId: receipt,
          mpesaMsisdn: device.customerPhone,
          actorEmail,
          actorRole,
          preserveLockState: true,
        });
      }

      const entitlement: ConfirmedPaymentEntitlement = {
        deviceId: device.id,
        amountCents: confirmedCents,
        receipt,
        confirmedAtMs: Date.now(),
      };
      setLocalConfirmedPayment(entitlement);
      onMarkConfirmedPayment?.(entitlement);

      const hours = computeUnlockHours(confirmedCents);
      setFeedback({
        type: 'success',
        text: `Payment confirmed (${formatKES(confirmedCents)}, Receipt ${receipt}). Click "Unlock Phone & Start ${hours}h Countdown" to unlock the phone.`,
      });
      return;
    }

    if (isFailed) {
      setStkPollingRef(null);
      const reason =
        data.errorMessage ||
        'M-Pesa STK payment failed or was cancelled by the customer.';
      setStkFailureReason(reason);
      setFeedback({
        type: 'error',
        text: `Payment failed: ${reason}`,
      });
    }
  };

  useEffect(() => {
    if (!stkPollingRef) {
      setStkElapsedSec(0);
      return;
    }
    const tickId = setInterval(() => {
      const elapsed = Math.floor((Date.now() - stkPollingRef.startedAtMs) / 1000);
      setStkElapsedSec(elapsed);
      if (elapsed >= 120) {
        setStkPollingRef(null);
        setStkFailureReason(
          'Timed out waiting 120s for M-Pesa PIN confirmation.',
        );
      }
    }, 1000);
    const pollId = setInterval(() => {
      void checkStkConfirmationOnce(stkPollingRef);
    }, 3000);
    return () => {
      clearInterval(tickId);
      clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stkPollingRef?.reference, stkPollingRef?.startedAtMs]);

  const handleTriggerStkPush = async () => {
    const amountKes = Number.parseFloat(payAmountKes);
    if (!Number.isFinite(amountKes) || amountKes < 1) {
      setFeedback({ type: 'error', text: 'Enter a valid KES amount >= 1.' });
      return;
    }
    const amountCents = Math.round(amountKes * 100);
    setPaySubmitting(true);
    setFeedback(null);
    setStkFailureReason(null);
    try {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in required for STK Push.');
      const res = await fetch('/api/payhero/stk-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phoneNumber: device.customerPhone,
          contractId: device.contractId,
          customerName: device.customerName,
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
        throw new Error(json.error || 'PayHero STK Push failed.');
      }
      const ref =
        json.payhero?.reference ||
        json.payhero?.CheckoutRequestID ||
        json.payhero?.checkout_request_id ||
        '';
      if (ref) {
        setStkPollingRef({
          reference: ref,
          expectedAmountCents: amountCents,
          startedAtMs: Date.now(),
        });
        setFeedback({
          type: 'success',
          text: `M-Pesa STK Push sent to ${device.customerPhone} for ${formatKES(amountCents)}. Waiting for PIN confirmation (Ref: ${ref})...`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `M-Pesa STK Push sent to ${device.customerPhone} for ${formatKES(amountCents)} (Ref: ${device.contractId}).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'STK Push failed.',
      });
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleRecordManualPayment = async () => {
    const amountKes = Number.parseFloat(payAmountKes);
    if (!Number.isFinite(amountKes) || amountKes < 1) {
      setFeedback({ type: 'error', text: 'Enter a valid KES amount >= 1.' });
      return;
    }
    if (payRef.trim().length < 3) {
      setFeedback({
        type: 'error',
        text: 'Reference code must be at least 3 characters.',
      });
      return;
    }
    const amountCents = Math.round(amountKes * 100);
    setPaySubmitting(true);
    setFeedback(null);
    try {
      await recordManualPayment({
        userId,
        device,
        amountCents,
        referenceCode: payRef.trim(),
        channel: 'MPESA_C2B',
        mpesaTransId: payRef.trim(),
        mpesaMsisdn: device.customerPhone,
        actorEmail,
        actorRole,
        preserveLockState: true,
      });
      const entitlement: ConfirmedPaymentEntitlement = {
        deviceId: device.id,
        amountCents,
        receipt: payRef.trim(),
        confirmedAtMs: Date.now(),
      };
      setLocalConfirmedPayment(entitlement);
      onMarkConfirmedPayment?.(entitlement);
      const hours = computeUnlockHours(amountCents);
      setFeedback({
        type: 'success',
        text: `Confirmed ${formatKES(amountCents)} payment. Click "Unlock Phone & Start ${hours}h Countdown" to unlock the phone.`,
      });
      setPayRef(`MPESA_${Date.now().toString().slice(-6)}`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record payment.',
      });
    } finally {
      setPaySubmitting(false);
    }
  };

  const paidPct =
    device.loanAmountCents > 0
      ? Math.min(
          100,
          Math.round((device.amountPaidCents / device.loanAmountCents) * 100),
        )
      : 0;
  const remainingCents = Math.max(
    0,
    device.loanAmountCents - device.amountPaidCents,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Device control drawer for ${device.customerName}`}
    >
      <div className="w-full max-w-2xl bg-[#0E1420] border-l border-slate-800 h-full flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4 bg-[#111827]">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-lg font-semibold text-slate-100">
                {device.customerName}
              </h2>
              <LockStateLabel state={device.lockState} />
              <PaymentStatusLabel status={device.paymentStatus} />
            </div>
            <div className="mt-1 text-xs text-slate-400 flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>{device.deviceName}</span>
              <span aria-hidden="true">·</span>
              <span>IMEI *{device.imeiLast4}</span>
              <span aria-hidden="true">·</span>
              <span>{device.contractId}</span>
              <span aria-hidden="true">·</span>
              <span>{device.customerPhone}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close device drawer"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="px-6 py-2.5 border-b border-slate-800 flex items-center gap-2 bg-[#0B0F17]">
          {(
            [
              { id: 'CONTROLS', label: 'Remote Controls' },
              {
                id: 'COMMANDS',
                label: `Command Log (${commands.length})`,
              },
              {
                id: 'PAYMENTS',
                label: `KES Payments (${payments.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap min-h-[38px] ${
                activeTab === tab.id
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs leading-relaxed flex items-start gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : 'bg-red-950/40 border-red-800/60 text-red-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {activeTab === 'CONTROLS' && (
            <>
              {/* Financial Summary */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-slate-400">
                      Loan Repayment Progress
                    </div>
                    <div className="mt-1 text-xl font-semibold text-slate-100 font-mono tabular-nums">
                      {formatKES(device.amountPaidCents)}{' '}
                      <span className="text-sm font-normal text-slate-400">
                        / {formatKES(device.loanAmountCents)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs text-slate-400">Remaining</div>
                    <div className="text-base font-semibold text-amber-300">
                      {formatKES(remainingCents)}
                    </div>
                  </div>
                </div>

                <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all"
                    style={{ width: `${paidPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80 text-xs">
                  <div>
                    <div className="text-slate-400">Deposit Paid</div>
                    <div className="mt-0.5 font-mono tabular-nums text-slate-200">
                      {formatKES(device.depositCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Daily Installment</div>
                    <div className="mt-0.5 font-mono tabular-nums text-slate-200">
                      {formatKES(device.dailyInstallmentCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Next Due / Lock Time</div>
                    <div className="mt-0.5 font-mono tabular-nums text-slate-200">
                      {formatTimestampMs(
                        unlockedUntilEpochMs || device.nextDueDateEpochMs,
                      )}
                    </div>
                  </div>
                </div>

                {device.lockState === 'UNLOCKED' &&
                  (unlockedUntilEpochMs || device.nextDueDateEpochMs) > 0 && (
                    <div className="pt-3 border-t border-slate-800/80 space-y-1.5">
                      <div className="text-xs font-medium text-emerald-400">
                        Phone is Unlocked — Active Usage Countdown
                      </div>
                      <CountdownTimer
                        targetEpochMs={
                          unlockedUntilEpochMs || device.nextDueDateEpochMs
                        }
                      />
                    </div>
                  )}
              </div>

              {effectiveConfirmedPayment && (
                <div className="bg-emerald-950/30 border border-emerald-600/60 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Payment Confirmed:{' '}
                        {formatKES(effectiveConfirmedPayment.amountCents)}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-300">
                      Receipt: {effectiveConfirmedPayment.receipt}
                    </span>
                  </div>
                  <div className="text-xs text-emerald-200/90 font-mono tabular-nums">
                    Unlock Entitlement: (
                    {formatKES(effectiveConfirmedPayment.amountCents)} /{' '}
                    {formatKES(device.dailyInstallmentCents)}) × 24h ={' '}
                    <strong>
                      {computeUnlockHours(effectiveConfirmedPayment.amountCents)}
                      h
                    </strong>{' '}
                    (includes exact offline auto-lock timestamp)
                  </div>
                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() =>
                      void handleDispatch(
                        'UNLOCK',
                        effectiveConfirmedPayment.amountCents,
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 min-h-[44px]"
                  >
                    <Unlock className="w-4 h-4" />
                    {busyCommand === 'UNLOCK'
                      ? 'Unlocking Phone...'
                      : `Unlock Phone & Start ${computeUnlockHours(effectiveConfirmedPayment.amountCents)}h Countdown`}
                  </button>
                </div>
              )}

              {/* Hardware & DPC Telemetry */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">
                  Android Agent Telemetry & Attestation
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <Battery className="w-3.5 h-3.5" /> Battery
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-slate-200">
                      {device.batteryPct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5" /> Network
                    </div>
                    <div className="mt-1 font-mono text-slate-200">
                      {device.networkType || 'Unknown'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5" /> SIM State
                    </div>
                    <div className="mt-1 font-mono text-slate-200">
                      {device.simState || 'Unknown'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5" /> Device Owner
                    </div>
                    <div className="mt-1 font-medium text-slate-200">
                      {device.deviceOwnerActive ? 'Enforced' : 'Pending Setup'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5" /> FCM Push Channel
                    </div>
                    <div className="mt-1 font-medium text-slate-200">
                      {device.fcmToken ? 'Token Registered' : 'WorkManager Poll'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" /> Last Check-In
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-slate-200">
                      {formatTimestampMs(device.lastCheckInEpochMs)}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">P-256 Key Fingerprint</span>
                    <span className="font-mono text-slate-300 truncate max-w-xs">
                      {device.publicKeyFingerprint || 'Not attested yet'}
                    </span>
                  </div>
                  {pairingCode && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">
                        Local Staff Release Code
                      </span>
                      <span className="font-mono text-sky-300">
                        {getStaffReleaseCode(pairingCode.code)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Staged Command Controls */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Staged Enforcement & Remote Commands
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Dispatches AES-256-GCM payload + high-priority data-only FCM push.
                    </p>
                  </div>
                  <select
                    aria-label="Target Android Agent Package"
                    value={packageName}
                    onChange={(e) =>
                      setPackageName(
                        e.target.value as
                          | 'com.dom.manager'
                          | 'com.aistudio.finguarddpc.kqvxmr',
                      )
                    }
                    className="bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-300 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="com.dom.manager">Prod: com.dom.manager</option>
                    <option value="com.aistudio.finguarddpc.kqvxmr">
                      Debug: com.aistudio.finguarddpc.kqvxmr
                    </option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="notice-text-input"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Overdue / Lockout Notice Message ({noticeText.length}/300)
                  </label>
                  <textarea
                    id="notice-text-input"
                    rows={2}
                    maxLength={300}
                    value={noticeText}
                    onChange={(e) => setNoticeText(e.target.value)}
                    className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() => void handleDispatch('DISPLAY_NOTICE')}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 disabled:opacity-50 transition-colors min-h-[44px]"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {busyCommand === 'DISPLAY_NOTICE'
                      ? 'Sending Notice...'
                      : 'Stage 1: Send Warning Notice'}
                  </button>

                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() => setConfirmLockOpen(true)}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-200 disabled:opacity-50 transition-colors min-h-[44px]"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    Stage 2: Enforce Full Kiosk Lock
                  </button>

                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() => void handleDispatch('UNLOCK')}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 disabled:opacity-50 transition-colors min-h-[44px]"
                  >
                    <Unlock className="w-4 h-4 shrink-0" />
                    {busyCommand === 'UNLOCK'
                      ? 'Unlocking...'
                      : 'Unlock Device (Keep DPC)'}
                  </button>

                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() => void handleDispatch('REQUEST_CHECK_IN')}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-50 transition-colors min-h-[44px]"
                  >
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    {busyCommand === 'REQUEST_CHECK_IN'
                      ? 'Requesting...'
                      : 'Request Immediate Check-In'}
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={busyCommand !== null || !canModifyReleased}
                    onClick={() => void handleDispatch('SYNC_STATUS')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-800/60 hover:bg-slate-800 border border-slate-700/70 text-slate-300 disabled:opacity-50 min-h-[40px]"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Sync Policy State
                  </button>

                  <button
                    type="button"
                    disabled={
                      busyCommand !== null || !canModifyReleased || !canRelease
                    }
                    onClick={() => setConfirmReleaseOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-200 disabled:opacity-40 min-h-[40px]"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Stage 3: Authorize Final Release
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'COMMANDS' && (
            <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
              {commands.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No remote commands dispatched to this device yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {commands.map((cmd) => (
                    <div key={cmd.id} className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-100">
                            {cmd.commandType}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">
                            via {cmd.source}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-mono font-medium ${
                            cmd.status === 'APPLIED'
                              ? 'text-emerald-400'
                              : cmd.status === 'FAILED'
                                ? 'text-red-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {cmd.status}
                        </span>
                      </div>
                      {cmd.noticeText && (
                        <p className="text-xs text-slate-300">{cmd.noticeText}</p>
                      )}
                      <div className="text-[11px] font-mono text-slate-500 flex items-center justify-between">
                        <span>ID: {cmd.id}</span>
                        <span>
                          {formatTimestampMs(resolveFirestoreTimeMs(cmd.createdAt))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'PAYMENTS' && (
            <div className="space-y-5">
              {/* PayHero STK Push & Manual Payment Recording */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">
                  Collect KES Installment (Ref: {device.contractId})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Amount (KES)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={payAmountKes}
                      onChange={(e) => setPayAmountKes(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      M-Pesa Reference (Manual Record)
                    </label>
                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 min-h-[42px]"
                    />
                  </div>
                </div>

                {Number.parseFloat(payAmountKes) > 0 && (
                  <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>
                      Entitlement after confirmation:{' '}
                      <strong className="text-slate-200">
                        {computeUnlockHours(
                          Math.round(Number.parseFloat(payAmountKes) * 100),
                        )}
                        h
                      </strong>{' '}
                      (KES {payAmountKes} /{' '}
                      {formatKES(device.dailyInstallmentCents)} × 24h)
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={paySubmitting || Boolean(stkPollingRef)}
                    onClick={() => void handleTriggerStkPush()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 min-h-[42px]"
                  >
                    <CreditCard className="w-4 h-4" />
                    {stkPollingRef
                      ? 'Waiting for Confirmation...'
                      : 'Send PayHero STK & Wait'}
                  </button>
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => void handleRecordManualPayment()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-50 min-h-[42px]"
                  >
                    <Check className="w-4 h-4" />
                    Record Confirmed M-Pesa Payment
                  </button>
                </div>

                {stkPollingRef && (
                  <div className="bg-[#0B0F17] border border-sky-700/60 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs">
                      <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-slate-100">
                          Waiting for customer M-Pesa PIN confirmation...
                        </div>
                        <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                          Ref: {stkPollingRef.reference} · {stkElapsedSec}s / 120s
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void checkStkConfirmationOnce(stkPollingRef)
                        }
                        className="px-2.5 py-1.5 text-xs bg-sky-600/20 border border-sky-500/40 text-sky-200 rounded-md"
                      >
                        Check Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setStkPollingRef(null)}
                        className="px-2.5 py-1.5 text-xs bg-slate-800 border border-slate-700 text-slate-300 rounded-md"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                {stkFailureReason && !stkPollingRef && (
                  <div className="bg-red-950/40 border border-red-800/60 rounded-lg p-3 text-xs text-red-200 flex items-start gap-2">
                    <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{stkFailureReason}</span>
                  </div>
                )}

                {effectiveConfirmedPayment && (
                  <div className="bg-emerald-950/30 border border-emerald-600/60 rounded-lg p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-emerald-300">
                        Payment Confirmed:{' '}
                        {formatKES(effectiveConfirmedPayment.amountCents)} (Ref:{' '}
                        {effectiveConfirmedPayment.receipt})
                      </span>
                      <span className="font-mono text-emerald-200">
                        {computeUnlockHours(
                          effectiveConfirmedPayment.amountCents,
                        )}
                        h unlock
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busyCommand !== null || !canModifyReleased}
                      onClick={() =>
                        void handleDispatch(
                          'UNLOCK',
                          effectiveConfirmedPayment.amountCents,
                        )
                      }
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 min-h-[42px]"
                    >
                      <Unlock className="w-4 h-4" />
                      {busyCommand === 'UNLOCK'
                        ? 'Unlocking Phone...'
                        : `Unlock Phone & Start ${computeUnlockHours(effectiveConfirmedPayment.amountCents)}h Countdown`}
                    </button>
                  </div>
                )}

                {device.lockState === 'UNLOCKED' &&
                  (unlockedUntilEpochMs || device.nextDueDateEpochMs) > 0 && (
                    <div className="bg-[#0B0F17] border border-emerald-800/50 rounded-lg p-3.5 space-y-1.5">
                      <div className="text-xs font-semibold text-emerald-400">
                        Phone is Unlocked — Countdown Running
                      </div>
                      <CountdownTimer
                        targetEpochMs={
                          unlockedUntilEpochMs || device.nextDueDateEpochMs
                        }
                      />
                    </div>
                  )}
              </div>

              <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
                {payments.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    No KES payments recorded for this device yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80">
                    {payments.map((p) => (
                      <div
                        key={p.id}
                        className="p-4 flex items-center justify-between gap-4"
                      >
                        <div>
                          <div className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                            {formatKES(p.amountCents)}
                          </div>
                          <div className="text-xs text-slate-400 font-mono mt-0.5">
                            {p.channel} · Ref {p.referenceCode}
                          </div>
                        </div>
                        <div className="text-right">
                          <PaymentStatusLabel status={p.status} />
                          <div className="text-[11px] font-mono text-slate-500 mt-1">
                            {formatTimestampMs(resolveFirestoreTimeMs(p.createdAt))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Stage 2 Kiosk Lock Confirmation Modal */}
      {confirmLockOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full bg-[#111827] border border-red-800/60 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h4 className="text-base font-semibold text-slate-100">
                Confirm Full Kiosk Lockout
              </h4>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              This places <strong>{device.customerName}</strong>&apos;s phone ({device.deviceName}) into Stage 2 Device Owner{' '}
              <span className="font-mono text-xs">startLockTask()</span> mode, disabling Home, Recents, status bar, USB/ADB, and third-party apps until payment is reconciled.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmLockOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyCommand === 'LOCK'}
                onClick={() => void handleDispatch('LOCK')}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg min-h-[40px]"
              >
                {busyCommand === 'LOCK' ? 'Locking...' : 'Enforce Kiosk Lock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 3 Final Release Confirmation Modal */}
      {confirmReleaseOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full bg-[#111827] border border-sky-800/60 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-sky-400">
              <ShieldCheck className="w-5 h-5 shrink-0" />
              <h4 className="text-base font-semibold text-slate-100">
                Authorize Permanent Device Release
              </h4>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Stage 3 release clears all Device Owner financing policies (factory reset lock, safe boot block, uninstall block) and unpairs the Z3X Agent permanently. Type{' '}
              <span className="font-mono text-sky-300">{device.contractId}</span>{' '}
              to confirm.
            </p>
            <input
              type="text"
              value={releaseConfirmInput}
              onChange={(e) => setReleaseConfirmInput(e.target.value)}
              placeholder={device.contractId}
              className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-500 min-h-[42px]"
            />
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmReleaseOpen(false);
                  setReleaseConfirmInput('');
                }}
                className="px-4 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  releaseConfirmInput.trim() !== device.contractId ||
                  busyCommand === 'RELEASE'
                }
                onClick={() => void handleDispatch('RELEASE')}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-lg min-h-[40px]"
              >
                {busyCommand === 'RELEASE'
                  ? 'Releasing...'
                  : 'Confirm Final Release'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
