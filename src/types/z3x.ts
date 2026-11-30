import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_PROJECT_NUMBER = firebaseConfig.messagingSenderId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const SUPER_ADMIN_EMAIL = 'kelvinkirui30@gmail.com';
export const SUPER_ADMIN_EMAILS = [
  'kelvinkirui30@gmail.com',
  'shadowvybez001@gmail.com',
] as const;

export const ANDROID_PACKAGES = {
  DEBUG: 'com.aistudio.finguarddpc.kqvxmr',
  PRODUCTION: 'com.dom.manager',
} as const;

export const DEVICE_ADMIN_RECEIVER_SUFFIX = '.dpc.FinGuardDeviceAdminReceiver';

export const DEVICE_ADMIN_COMPONENTS = {
  PRODUCTION: 'com.dom.manager/com.example.dpc.FinGuardDeviceAdminReceiver',
  DEBUG: 'com.aistudio.finguarddpc.kqvxmr/com.example.dpc.FinGuardDeviceAdminReceiver',
} as const;

export type PaymentStatus = 'PAID' | 'PARTIAL' | 'PENDING' | 'OVERDUE' | 'COMPLETED';
export type LockState = 'UNLOCKED' | 'OVERDUE_NOTICE' | 'KIOSK_LOCKED' | 'RELEASED';
export type CommandType =
  | 'DISPLAY_NOTICE'
  | 'LOCK'
  | 'UNLOCK'
  | 'RELEASE'
  | 'REQUEST_CHECK_IN'
  | 'SYNC_STATUS'
  | 'HEARTBEAT';
export type CommandStatus = 'PENDING' | 'APPLIED' | 'FAILED';
export type PaymentChannel = 'PAYHERO_C2B' | 'MPESA_C2B' | 'SIMULATED';
export type PairingStatus = 'ACTIVE' | 'CONSUMED' | 'REVOKED';
export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'ASSISTANT';

export interface DeviceRecord {
  id: string;
  userId: string;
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
  paymentStatus: PaymentStatus;
  lockState: LockState;
  deviceOwnerActive: boolean;
  publicKeyFingerprint: string;
  batteryPct: number;
  networkType: string;
  simState: string;
  noticeMessage: string;
  fcmToken: string;
  encryptedPayload: string;
  payloadIv: string;
  payloadDigest: string;
  lastCommandId: string;
  lastCheckInEpochMs: number;
  nextDueDateEpochMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommandRecord {
  id: string;
  userId: string;
  deviceId: string;
  commandType: CommandType;
  source: string;
  status: CommandStatus;
  noticeText: string;
  signatureValid: boolean;
  encryptedPayload: string;
  payloadIv: string;
  payloadDigest: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  deviceId: string;
  amountCents: number;
  referenceCode: string;
  channel: PaymentChannel;
  mpesaTransId: string;
  mpesaMsisdn: string;
  mpesaBillRef: string;
  encryptedReceipt: string;
  payloadIv: string;
  status: PaymentStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConfirmedPaymentEntitlement {
  deviceId: string;
  amountCents: number;
  receipt: string;
  confirmedAtMs: number;
}

export interface PairingCodeRecord {
  id: string;
  userId: string;
  code: string;
  deviceId: string;
  contractId: string;
  customerName: string;
  customerCarePhone: string;
  status: PairingStatus;
  expiresAtEpochMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffRecord {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  deviceId: string;
  actorEmail: string;
  actorRole: string;
  actionType: string;
  summary: string;
  p256Verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const FIELD_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  PAIRING_CODE_REGEX: /^[A-Z0-9]{6,16}$/,
  MAX_CENTS: 1_000_000_000,
  DEVICE_NAME_MAX: 80,
  CONTRACT_ID_MIN: 3,
  CONTRACT_ID_MAX: 64,
  LENDER_NAME_MIN: 2,
  LENDER_NAME_MAX: 80,
  CUSTOMER_NAME_MAX: 80,
  PHONE_MIN: 4,
  PHONE_MAX: 32,
  CARE_PHONE_MIN: 3,
  CARE_PHONE_MAX: 32,
  NOTICE_MAX: 300,
  SUMMARY_MIN: 2,
  SUMMARY_MAX: 300,
  FCM_TOKEN_MAX: 512,
  ENCRYPTED_PAYLOAD_MAX: 8192,
} as const;
