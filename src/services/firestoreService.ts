import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { generateSafeDocId } from '../lib/crypto';
import type {
  AuditLogRecord,
  CommandRecord,
  CommandType,
  DeviceRecord,
  LockState,
  PairingCodeRecord,
  PaymentRecord,
  PaymentStatus,
  StaffRecord,
  StaffRole,
} from '../types/z3x';

function requireDb() {
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }
  return db;
}

export function subscribeDevices(
  userId: string,
  onData: (devices: DeviceRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/devices`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: DeviceRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<DeviceRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribeDeviceCommands(
  userId: string,
  deviceId: string,
  onData: (commands: CommandRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/devices/${deviceId}/commands`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CommandRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CommandRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribeDevicePayments(
  userId: string,
  deviceId: string,
  onData: (payments: PaymentRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/devices/${deviceId}/payments`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PaymentRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PaymentRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribeAllTenantPayments(
  userId: string,
  onData: (payments: PaymentRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = 'payments';
  const q = query(
    collectionGroup(database, 'payments'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PaymentRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PaymentRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribePairingCodes(
  userId: string,
  onData: (codes: PairingCodeRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/pairingCodes`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PairingCodeRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PairingCodeRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribeStaff(
  userId: string,
  onData: (staff: StaffRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/staff`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StaffRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export function subscribeAuditLogs(
  userId: string,
  onData: (logs: AuditLogRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const database = requireDb();
  const path = `users/${userId}/auditLogs`;
  const q = query(
    collection(database, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AuditLogRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AuditLogRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    },
  );
}

export async function createDeviceAndPairingCode(params: {
  userId: string;
  deviceId: string;
  deviceName: string;
  imeiLast4: string;
  contractId: string;
  lenderName: string;
  customerName: string;
  customerPhone: string;
  customerCarePhone: string;
  depositCents: number;
  loanAmountCents: number;
  dailyInstallmentCents: number;
  amountPaidCents: number;
  pairingCode: string;
  actorEmail: string;
  actorRole: string;
}): Promise<void> {
  const database = requireDb();
  const devicePath = `users/${params.userId}/devices/${params.deviceId}`;
  const pairingPath = `users/${params.userId}/pairingCodes/${params.pairingCode}`;
  const logId = generateSafeDocId('log');
  const logPath = `users/${params.userId}/auditLogs/${logId}`;

  const paymentStatus: PaymentStatus =
    params.amountPaidCents >= params.loanAmountCents
      ? 'COMPLETED'
      : params.amountPaidCents > 0
        ? 'PARTIAL'
        : 'PENDING';

  try {
    await setDoc(doc(database, devicePath), {
      userId: params.userId,
      deviceName: params.deviceName.trim().slice(0, 80),
      imeiLast4: params.imeiLast4.trim().slice(0, 4),
      contractId: params.contractId.trim().slice(0, 64),
      lenderName: params.lenderName.trim().slice(0, 80),
      customerName: params.customerName.trim().slice(0, 80),
      customerPhone: params.customerPhone.trim().slice(0, 32),
      customerCarePhone: params.customerCarePhone.trim().slice(0, 32),
      depositCents: params.depositCents,
      loanAmountCents: params.loanAmountCents,
      dailyInstallmentCents: params.dailyInstallmentCents,
      amountPaidCents: params.amountPaidCents,
      paymentStatus,
      lockState: 'UNLOCKED' as LockState,
      deviceOwnerActive: false,
      publicKeyFingerprint: '',
      batteryPct: 100,
      networkType: 'PENDING_ENROLLMENT',
      simState: 'UNKNOWN',
      noticeMessage: '',
      fcmToken: '',
      encryptedPayload: '',
      payloadIv: '',
      payloadDigest: '',
      lastCommandId: '',
      lastCheckInEpochMs: 0,
      nextDueDateEpochMs: Date.now() + 24 * 60 * 60 * 1000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, devicePath);
  }

  try {
    await setDoc(doc(database, pairingPath), {
      userId: params.userId,
      code: params.pairingCode,
      deviceId: params.deviceId,
      contractId: params.contractId.trim().slice(0, 64),
      customerName: params.customerName.trim().slice(0, 80),
      customerCarePhone: params.customerCarePhone.trim().slice(0, 32),
      status: 'ACTIVE',
      expiresAtEpochMs: Date.now() + 7 * 24 * 60 * 60 * 1000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, pairingPath);
  }

  try {
    await setDoc(doc(database, logPath), {
      userId: params.userId,
      deviceId: params.deviceId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      actionType: 'ENROLL_DEVICE',
      summary: `Enrolled ${params.deviceName} (IMEI *${params.imeiLast4}) under contract ${params.contractId} with pairing code ${params.pairingCode}`,
      p256Verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }
}

export function deriveStateForCommand(
  commandType: CommandType,
  device: DeviceRecord,
): { lockState: LockState; paymentStatus: PaymentStatus } {
  switch (commandType) {
    case 'DISPLAY_NOTICE':
      return { lockState: 'OVERDUE_NOTICE', paymentStatus: 'OVERDUE' };
    case 'LOCK':
      return { lockState: 'KIOSK_LOCKED', paymentStatus: 'OVERDUE' };
    case 'UNLOCK':
      return {
        lockState: 'UNLOCKED',
        paymentStatus:
          device.amountPaidCents >= device.loanAmountCents ? 'COMPLETED' : 'PAID',
      };
    case 'RELEASE':
      return { lockState: 'RELEASED', paymentStatus: 'COMPLETED' };
    default:
      return { lockState: device.lockState, paymentStatus: device.paymentStatus };
  }
}

export async function dispatchRemoteCommand(params: {
  userId: string;
  device: DeviceRecord;
  commandType: CommandType;
  noticeText?: string;
  actorEmail: string;
  actorRole: string;
  packageName?: string;
  paidAmountCents?: number;
  unlockDurationHours?: number;
}): Promise<{
  commandId: string;
  fcmSent: boolean;
  fcmNote: string;
  lockAtEpochMs: number | null;
  unlockDurationHours: number | null;
}> {
  const database = requireDb();
  const commandId = generateSafeDocId('cmd');
  const logId = generateSafeDocId('log');
  const noticeText = (params.noticeText || '').trim().slice(0, 300);
  const idToken = await auth?.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('Authentication token unavailable. Please sign in again.');
  }

  const response = await fetch('/api/commands/dispatch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      userId: params.userId,
      deviceId: params.device.id,
      commandId,
      commandType: params.commandType,
      noticeText,
      fcmToken: params.device.fcmToken,
      packageName: params.packageName || 'com.dom.manager',
      actorRole: params.actorRole,
      paidAmountCents: params.paidAmountCents,
      dailyInstallmentCents: params.device.dailyInstallmentCents,
      unlockDurationHours: params.unlockDurationHours,
    }),
  });

  const payload = (await response.json()) as {
    ok?: boolean;
    error?: string;
    firestoreWritten?: boolean;
    fcmSent?: boolean;
    fcmNote?: string;
    encryptedPayload?: string;
    payloadIv?: string;
    payloadDigest?: string;
    lockAtEpochMs?: number | null;
    nextDueDateEpochMs?: number | null;
    unlockDurationHours?: number | null;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Failed to dispatch remote command.');
  }

  if (!payload.firestoreWritten) {
    const { lockState, paymentStatus } = deriveStateForCommand(
      params.commandType,
      params.device,
    );
    const commandPath = `users/${params.userId}/devices/${params.device.id}/commands/${commandId}`;
    const devicePath = `users/${params.userId}/devices/${params.device.id}`;
    const logPath = `users/${params.userId}/auditLogs/${logId}`;

    try {
      await setDoc(doc(database, commandPath), {
        userId: params.userId,
        deviceId: params.device.id,
        commandType: params.commandType,
        source: 'WEB_PORTAL',
        status: payload.fcmSent ? 'APPLIED' : 'PENDING',
        noticeText,
        signatureValid: true,
        encryptedPayload: payload.encryptedPayload || '',
        payloadIv: payload.payloadIv || '',
        payloadDigest: payload.payloadDigest || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, commandPath);
    }

    const updatedNextDue =
      params.commandType === 'UNLOCK' &&
      typeof payload.nextDueDateEpochMs === 'number' &&
      payload.nextDueDateEpochMs > 0
        ? payload.nextDueDateEpochMs
        : params.device.nextDueDateEpochMs;

    try {
      await updateDoc(doc(database, devicePath), {
        lockState,
        paymentStatus,
        noticeMessage:
          params.commandType === 'DISPLAY_NOTICE' || params.commandType === 'LOCK'
            ? noticeText || params.device.noticeMessage
            : params.commandType === 'UNLOCK' || params.commandType === 'RELEASE'
              ? ''
              : params.device.noticeMessage,
        lastCommandId: commandId,
        nextDueDateEpochMs: updatedNextDue,
        encryptedPayload: payload.encryptedPayload || params.device.encryptedPayload,
        payloadIv: payload.payloadIv || params.device.payloadIv,
        payloadDigest: payload.payloadDigest || params.device.payloadDigest,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, devicePath);
    }

    try {
      const unlockDetail =
        params.commandType === 'UNLOCK' && payload.unlockDurationHours
          ? ` · ${payload.unlockDurationHours}h offline lock timer until ${new Date(updatedNextDue).toISOString()}`
          : '';
      await setDoc(doc(database, logPath), {
        userId: params.userId,
        deviceId: params.device.id,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        actionType: params.commandType,
        summary: `Dispatched ${params.commandType} to ${params.device.deviceName} (${params.device.contractId})${unlockDetail}${noticeText ? `: "${noticeText.slice(0, 80)}"` : ''}`.slice(0, 300),
        p256Verified: Boolean(params.device.publicKeyFingerprint),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, logPath);
    }
  }

  return {
    commandId,
    fcmSent: Boolean(payload.fcmSent),
    fcmNote: payload.fcmNote || 'Command queued for WorkManager reconciliation',
    lockAtEpochMs: payload.lockAtEpochMs ?? null,
    unlockDurationHours: payload.unlockDurationHours ?? null,
  };
}

export async function applyAgentCheckInToDevice(params: {
  userId: string;
  device: DeviceRecord;
  batteryPct?: number;
  networkType?: string;
  simState?: string;
  deviceOwnerActive?: boolean;
  publicKeyFingerprint?: string;
  fcmToken?: string;
  receivedAtMs: number;
}): Promise<void> {
  const database = requireDb();
  const devicePath = `users/${params.userId}/devices/${params.device.id}`;
  try {
    await updateDoc(doc(database, devicePath), {
      batteryPct:
        typeof params.batteryPct === 'number'
          ? Math.max(0, Math.min(100, Math.round(params.batteryPct)))
          : params.device.batteryPct,
      networkType:
        params.networkType !== undefined
          ? params.networkType.slice(0, 32)
          : params.device.networkType,
      simState:
        params.simState !== undefined
          ? params.simState.slice(0, 32)
          : params.device.simState,
      deviceOwnerActive:
        typeof params.deviceOwnerActive === 'boolean'
          ? params.deviceOwnerActive
          : params.device.deviceOwnerActive,
      publicKeyFingerprint:
        params.publicKeyFingerprint !== undefined &&
        params.publicKeyFingerprint.length > 0
          ? params.publicKeyFingerprint.slice(0, 128)
          : params.device.publicKeyFingerprint,
      fcmToken:
        params.fcmToken !== undefined && params.fcmToken.length > 0
          ? params.fcmToken.slice(0, 512)
          : params.device.fcmToken,
      lastCheckInEpochMs: params.receivedAtMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, devicePath);
  }
}

export async function recordManualPayment(params: {
  userId: string;
  device: DeviceRecord;
  amountCents: number;
  referenceCode: string;
  channel: 'PAYHERO_C2B' | 'MPESA_C2B' | 'SIMULATED';
  mpesaTransId: string;
  mpesaMsisdn: string;
  actorEmail: string;
  actorRole: string;
  preserveLockState?: boolean;
}): Promise<void> {
  const database = requireDb();
  const paymentId = generateSafeDocId('pay');
  const paymentPath = `users/${params.userId}/devices/${params.device.id}/payments/${paymentId}`;
  const devicePath = `users/${params.userId}/devices/${params.device.id}`;
  const logId = generateSafeDocId('log');
  const logPath = `users/${params.userId}/auditLogs/${logId}`;

  const newPaid = Math.min(
    1_000_000_000,
    params.device.amountPaidCents + params.amountCents,
  );
  const newStatus: PaymentStatus =
    newPaid >= params.device.loanAmountCents ? 'COMPLETED' : 'PAID';
  const newLockState: LockState = params.preserveLockState
    ? params.device.lockState
    : params.device.lockState === 'KIOSK_LOCKED' ||
        params.device.lockState === 'OVERDUE_NOTICE'
      ? 'UNLOCKED'
      : params.device.lockState;

  try {
    await setDoc(doc(database, paymentPath), {
      userId: params.userId,
      deviceId: params.device.id,
      amountCents: params.amountCents,
      referenceCode: params.referenceCode.trim().slice(0, 64),
      channel: params.channel,
      mpesaTransId: params.mpesaTransId.trim().slice(0, 64),
      mpesaMsisdn: params.mpesaMsisdn.trim().slice(0, 32),
      mpesaBillRef: params.device.contractId,
      encryptedReceipt: '',
      payloadIv: '',
      status: newStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, paymentPath);
  }

  try {
    await updateDoc(doc(database, devicePath), {
      amountPaidCents: newPaid,
      paymentStatus: newStatus,
      lockState: newLockState,
      noticeMessage: newLockState === 'UNLOCKED' ? '' : params.device.noticeMessage,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, devicePath);
  }

  try {
    await setDoc(doc(database, logPath), {
      userId: params.userId,
      deviceId: params.device.id,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      actionType: 'RECORD_PAYMENT',
      summary: `Confirmed ${params.channel} payment of KES ${(params.amountCents / 100).toFixed(2)} (Ref ${params.referenceCode}) for ${params.device.contractId}`,
      p256Verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }
}

export async function upsertStaffMember(params: {
  userId: string;
  staffId?: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
  actorEmail: string;
  actorRole: string;
}): Promise<void> {
  const database = requireDb();
  const id = params.staffId || generateSafeDocId('staff');
  const staffPath = `users/${params.userId}/staff/${id}`;
  const logId = generateSafeDocId('log');
  const logPath = `users/${params.userId}/auditLogs/${logId}`;

  try {
    if (params.staffId) {
      await updateDoc(doc(database, staffPath), {
        email: params.email.trim().toLowerCase().slice(0, 120),
        displayName: params.displayName.trim().slice(0, 80),
        role: params.role,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(database, staffPath), {
        userId: params.userId,
        email: params.email.trim().toLowerCase().slice(0, 120),
        displayName: params.displayName.trim().slice(0, 80),
        role: params.role,
        active: params.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      params.staffId ? OperationType.UPDATE : OperationType.CREATE,
      staffPath,
    );
  }

  try {
    await setDoc(doc(database, logPath), {
      userId: params.userId,
      deviceId: 'SYSTEM_RBAC',
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      actionType: params.staffId ? 'UPDATE_STAFF' : 'ADD_STAFF',
      summary: `${params.staffId ? 'Updated' : 'Added'} staff ${params.email} with role ${params.role} (${params.active ? 'ACTIVE' : 'SUSPENDED'})`,
      p256Verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }
}

export async function removeStaffMember(params: {
  userId: string;
  staffId: string;
  targetEmail: string;
  actorEmail: string;
  actorRole: string;
}): Promise<void> {
  const database = requireDb();
  const staffPath = `users/${params.userId}/staff/${params.staffId}`;
  const logId = generateSafeDocId('log');
  const logPath = `users/${params.userId}/auditLogs/${logId}`;

  try {
    await deleteDoc(doc(database, staffPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, staffPath);
  }

  try {
    await setDoc(doc(database, logPath), {
      userId: params.userId,
      deviceId: 'SYSTEM_RBAC',
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      actionType: 'REMOVE_STAFF',
      summary: `Removed staff member ${params.targetEmail}`,
      p256Verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }
}

export async function revokePairingCode(params: {
  userId: string;
  codeId: string;
}): Promise<void> {
  const database = requireDb();
  const path = `users/${params.userId}/pairingCodes/${params.codeId}`;
  try {
    await updateDoc(doc(database, path), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
