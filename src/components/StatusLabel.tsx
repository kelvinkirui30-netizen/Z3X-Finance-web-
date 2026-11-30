import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import type { LockState, PaymentStatus } from '../types/z3x';

export function LockStateLabel({ state }: { state: LockState }) {
  switch (state) {
    case 'UNLOCKED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <Unlock className="w-3.5 h-3.5 shrink-0" />
          Unlocked
        </span>
      );
    case 'OVERDUE_NOTICE':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Overdue Notice
        </span>
      );
    case 'KIOSK_LOCKED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          Kiosk Locked
        </span>
      );
    case 'RELEASED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          Released
        </span>
      );
  }
}

export function PaymentStatusLabel({ status }: { status: PaymentStatus }) {
  switch (status) {
    case 'PAID':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Paid
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Completed
        </span>
      );
    case 'PARTIAL':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Partial
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Pending
        </span>
      );
    case 'OVERDUE':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Overdue
        </span>
      );
  }
}
