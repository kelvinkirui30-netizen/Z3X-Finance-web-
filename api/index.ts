import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';

interface AppletFirebaseConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function loadAppletConfig(): AppletFirebaseConfig {
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidatePaths.push(
      path.resolve(currentDir, '../firebase-applet-config.json'),
    );
  } catch {
    // Ignore import.meta.url resolution error in CJS contexts
  }

  for (const configPath of candidatePaths) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppletFirebaseConfig>;
      if (parsed.projectId && parsed.firestoreDatabaseId) {
        return {
          projectId: parsed.projectId,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
        };
      }
    } catch {
      // Try next path or env fallback
    }
  }

  return {
    projectId:
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      'gen-lang-client-0597052784',
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID ||
      process.env.VITE_FIREBASE_DATABASE_ID ||
      'ai-studio-z3xfinanceportal-82937a72-27ea-4b9a-8037-a7be15659dce',
  };
}

const {
  projectId: FIREBASE_PROJECT_ID,
  firestoreDatabaseId: FIRESTORE_DATABASE_ID,
} = loadAppletConfig();

const SUPER_ADMIN_EMAILS = new Set([
  'kelvinkirui30@gmail.com',
  'shadowvybez001@gmail.com',
]);
const PAYHERO_BASE_URL = 'https://backend.payhero.co.ke/api/v2';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_REF_RE = /^[a-zA-Z0-9_.-]{3,128}$/;
const ALLOWED_COMMANDS = new Set([
  'DISPLAY_NOTICE',
  'LOCK',
  'UNLOCK',
  'RELEASE',
  'REQUEST_CHECK_IN',
  'SYNC_STATUS',
  'HEARTBEAT',
]);

let adminApp: App | null = null;
let adminMessaging: Messaging | null = null;

function resolveServiceAccount(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const rawKey =
        (typeof parsed.private_key === 'string' && parsed.private_key) ||
        (typeof parsed.privateKey === 'string' && parsed.privateKey) ||
        '';
      const clientEmail =
        (typeof parsed.client_email === 'string' && parsed.client_email) ||
        (typeof parsed.clientEmail === 'string' && parsed.clientEmail) ||
        '';
      const projectId =
        (typeof parsed.project_id === 'string' && parsed.project_id) ||
        (typeof parsed.projectId === 'string' && parsed.projectId) ||
        FIREBASE_PROJECT_ID;
      if (rawKey && clientEmail) {
        return {
          projectId,
          clientEmail,
          privateKey: rawKey.replace(/\\n/g, '\n'),
        };
      }
    } catch (err) {
      logServerError('firebase.service_account_parse', err);
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (clientEmail && privateKey) {
    return {
      projectId: FIREBASE_PROJECT_ID,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

function initFirebaseAdmin(): void {
  try {
    if (getApps().length) {
      adminApp = getApp();
    } else {
      const serviceAccount = resolveServiceAccount();
      adminApp = serviceAccount
        ? initializeApp({
            credential: cert(serviceAccount),
            projectId: serviceAccount.projectId || FIREBASE_PROJECT_ID,
          })
        : initializeApp({ projectId: FIREBASE_PROJECT_ID });
    }
    adminMessaging = getMessaging(adminApp);
  } catch (err) {
    logServerError('firebase.admin_init', err);
  }
}

interface DiagnosticRequest extends Request {
  requestId?: string;
  decodedToken?: DecodedIdToken;
}

type AuthenticatedRequest = DiagnosticRequest;

function logServerError(
  context: string,
  err: unknown,
  req?: DiagnosticRequest,
): void {
  const errorObj = err instanceof Error ? err : new Error(String(err));
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'api.error',
      context,
      requestId: req?.requestId ?? null,
      method: req?.method ?? null,
      path: req?.path ?? null,
      errorName: errorObj.name,
      errorMessage: errorObj.message,
      stack: errorObj.stack ?? null,
    }),
  );
}

function asyncRoute(
  handler: (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => Promise<void> | void,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req as AuthenticatedRequest, res, next)).catch(
      next,
    );
  };
}

initFirebaseAdmin();

async function verifyFirebaseCaller(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!adminApp) {
    res.status(503).json({
      error: 'Firebase Admin auth verifier is not initialized on the server.',
    });
    return;
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer authorization token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verified email is required.' });
      return;
    }
    req.decodedToken = decoded;
    next();
  } catch (err) {
    logServerError('auth.verify_id_token', err, req);
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
  }
}

/**
 * AES-256-GCM encryption matching Android Agent spec:
 * Key = SHA256("FinGuardDPC-AES256-GCM|<packageName>|<userId>|<deviceId>")
 * AAD = UTF-8("<userId>|<deviceId>")
 */
function encryptPayloadAes256Gcm(params: {
  plaintextJson: string;
  packageName: string;
  userId: string;
  deviceId: string;
}): { encryptedPayload: string; iv: string; digest: string } {
  const keyMaterial = `FinGuardDPC-AES256-GCM|${params.packageName}|${params.userId}|${params.deviceId}`;
  const key = crypto.createHash('sha256').update(keyMaterial, 'utf8').digest();
  const ivBytes = crypto.randomBytes(12);
  const aadBytes = Buffer.from(`${params.userId}|${params.deviceId}`, 'utf8');

  const cipher = crypto.createCipheriv('aes-256-gcm', key, ivBytes);
  cipher.setAAD(aadBytes);
  const encrypted = Buffer.concat([
    cipher.update(params.plaintextJson, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);

  const digest = crypto
    .createHash('sha256')
    .update(params.plaintextJson, 'utf8')
    .digest('hex');

  return {
    encryptedPayload: combined.toString('base64'),
    iv: ivBytes.toString('base64'),
    digest,
  };
}

function getPayHeroHeaders(): Record<string, string> | null {
  const rawToken = process.env.PAYHERO_BASIC_AUTH_TOKEN?.trim();
  if (!rawToken) return null;
  const authValue = rawToken.startsWith('Basic ')
    ? rawToken
    : `Basic ${rawToken}`;
  return {
    'Content-Type': 'application/json',
    Authorization: authValue,
  };
}

function parsePayHeroStatusPayload(
  data: Record<string, unknown>,
  fallbackRef: string,
) {
  const st =
    typeof data.response === 'object' && data.response !== null
      ? (data.response as Record<string, unknown>)
      : data;
  const rawStatus = String(st.status || st.Status || '').toUpperCase();
  const paid =
    rawStatus === 'SUCCESS' || rawStatus === 'COMPLETED' || st.ResultCode === 0;
  const failed =
    rawStatus === 'FAILED' ||
    rawStatus === 'CANCELLED' ||
    rawStatus === 'CANCELED' ||
    rawStatus === 'REJECTED' ||
    rawStatus === 'TIMEOUT' ||
    rawStatus === 'EXPIRED' ||
    (typeof st.ResultCode === 'number' && st.ResultCode !== 0);
  const state: 'SUCCESS' | 'FAILED' | 'QUEUED' = paid
    ? 'SUCCESS'
    : failed
      ? 'FAILED'
      : 'QUEUED';
  const amountKes = Number(st.amount ?? st.Amount ?? 0) || 0;
  const externalReference = String(
    st.external_reference || st.ExternalReference || '',
  ).trim();
  const receipt = String(
    st.provider_reference ||
      st.MpesaReceiptNumber ||
      st.mpesa_receipt_number ||
      st.reference ||
      fallbackRef,
  ).trim();
  const errorMessage =
    (typeof st.error_message === 'string' && st.error_message) ||
    (typeof st.ResultDesc === 'string' && st.ResultDesc) ||
    (typeof st.message === 'string' && st.message) ||
    undefined;

  return {
    state,
    paid,
    failed,
    pending: state === 'QUEUED',
    amountKes,
    externalReference,
    receipt,
    errorMessage,
  };
}

interface PendingWebhookPayment {
  id: string;
  externalReference: string;
  amountCents: number;
  mpesaReceipt: string;
  msisdn: string;
  receivedAtMs: number;
}

interface PendingAgentCheckIn {
  id: string;
  userId: string;
  deviceId: string;
  batteryPct?: number;
  networkType?: string;
  simState?: string;
  deviceOwnerActive?: boolean;
  publicKeyFingerprint?: string;
  fcmToken?: string;
  p256Verified: boolean;
  receivedAtMs: number;
}

interface QueuedDeviceCommand {
  commandId: string;
  command: string;
  commandType: string;
  deviceId: string;
  userId: string;
  noticeText: string;
  encrypted_payload: string;
  iv: string;
  issuedAtEpochMs: number;
  unlockedAtEpochMs?: number;
  lockAtEpochMs?: number;
  nextDueDateEpochMs?: number;
  unlockDurationHours?: number;
  offlineAutoLock?: boolean;
}

const MAX_PENDING_WEBHOOKS = 500;
const pendingWebhookQueue: PendingWebhookPayment[] = [];
const latestStkRefByContract = new Map<string, string>();
const pendingCheckInQueue: PendingAgentCheckIn[] = [];
const pendingCommandsByDevice = new Map<string, QueuedDeviceCommand[]>();

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path !== '/api' && !req.path.startsWith('/api/')) {
      next();
      return;
    }

    const diagReq = req as DiagnosticRequest;
    const requestId = `req_${crypto.randomUUID()}`;
    diagReq.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const startNs = process.hrtime.bigint();
    const method = req.method;
    const endpointPath = req.path;

    console.info(
      JSON.stringify({
        level: 'info',
        event: 'api.request',
        requestId,
        method,
        path: endpointPath,
      }),
    );

    res.on('finish', () => {
      const durationMs =
        Math.round(
          (Number(process.hrtime.bigint() - startNs) / 1_000_000) * 100,
        ) / 100;
      console.info(
        JSON.stringify({
          level: 'info',
          event: 'api.response',
          requestId,
          method,
          path: endpointPath,
          statusCode: res.statusCode,
          durationMs,
        }),
      );
    });

    next();
  });

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'z3x-finance-api',
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIRESTORE_DATABASE_ID,
    });
  });

  app.get('/api/config/status', (_req: Request, res: Response) => {
    res.json({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIRESTORE_DATABASE_ID,
      payheroConfigured: Boolean(
        process.env.PAYHERO_BASIC_AUTH_TOKEN && process.env.PAYHERO_CHANNEL_ID,
      ),
      adminInitialized: Boolean(adminApp),
      fcmConfigured: Boolean(
        adminMessaging &&
          (resolveServiceAccount() ||
            process.env.K_SERVICE ||
            process.env.GOOGLE_CLOUD_PROJECT),
      ),
    });
  });

  app.post(
    '/api/commands/dispatch',
    asyncRoute(verifyFirebaseCaller),
    asyncRoute(async (req: AuthenticatedRequest, res: Response) => {
      const caller = req.decodedToken!;
      const body = req.body as Record<string, unknown>;

      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
      const deviceId =
        typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      const commandId =
        typeof body.commandId === 'string' ? body.commandId.trim() : '';
      const commandType =
        typeof body.commandType === 'string' ? body.commandType.trim() : '';
      const noticeText =
        typeof body.noticeText === 'string'
          ? body.noticeText.trim().slice(0, 300)
          : '';
      const fcmToken =
        typeof body.fcmToken === 'string'
          ? body.fcmToken.trim().slice(0, 512)
          : '';
      const packageName =
        typeof body.packageName === 'string' &&
        (body.packageName === 'com.dom.manager' ||
          body.packageName === 'com.aistudio.finguarddpc.kqvxmr')
          ? body.packageName
          : 'com.dom.manager';

      if (
        !SAFE_ID_RE.test(userId) ||
        !SAFE_ID_RE.test(deviceId) ||
        !SAFE_ID_RE.test(commandId) ||
        !ALLOWED_COMMANDS.has(commandType)
      ) {
        res.status(400).json({ error: 'Invalid command dispatch parameters.' });
        return;
      }

      const isSuperAdmin =
        Boolean(caller.email) &&
        caller.email_verified === true &&
        SUPER_ADMIN_EMAILS.has(caller.email!.toLowerCase());
      if (caller.uid !== userId && !isSuperAdmin) {
        res.status(403).json({
          error: 'Forbidden: caller does not own this device fleet.',
        });
        return;
      }

      if (commandType === 'RELEASE') {
        const isTenantOwner = caller.uid === userId;
        if (!isSuperAdmin && !isTenantOwner) {
          res.status(403).json({
            error:
              'Forbidden: RELEASE requires SUPER_ADMIN or verified fleet owner privileges.',
          });
          return;
        }
      }

      const paidAmountCents = Number(body.paidAmountCents);
      const dailyInstallmentCents = Number(body.dailyInstallmentCents);
      const customUnlockHours = Number(body.unlockDurationHours);

      let unlockedAtEpochMs: number | undefined;
      let unlockDurationHours: number | undefined;
      let lockAtEpochMs: number | undefined;

      if (commandType === 'UNLOCK') {
        unlockedAtEpochMs = Date.now();
        if (
          Number.isFinite(paidAmountCents) &&
          paidAmountCents > 0 &&
          Number.isFinite(dailyInstallmentCents) &&
          dailyInstallmentCents > 0
        ) {
          unlockDurationHours =
            Math.round((paidAmountCents / dailyInstallmentCents) * 24 * 100) /
            100;
        } else if (Number.isFinite(customUnlockHours) && customUnlockHours > 0) {
          unlockDurationHours = Math.round(customUnlockHours * 100) / 100;
        } else {
          unlockDurationHours = 24;
        }
        lockAtEpochMs =
          unlockedAtEpochMs + Math.round(unlockDurationHours * 3600 * 1000);
      }

      const policyPayload: Record<string, unknown> = {
        command: commandType,
        commandType,
        deviceId,
        userId,
        noticeText,
        issuedAtEpochMs: Date.now(),
      };

      if (
        commandType === 'UNLOCK' &&
        unlockedAtEpochMs !== undefined &&
        lockAtEpochMs !== undefined &&
        unlockDurationHours !== undefined
      ) {
        policyPayload.unlockedAtEpochMs = unlockedAtEpochMs;
        policyPayload.lockAtEpochMs = lockAtEpochMs;
        policyPayload.nextDueDateEpochMs = lockAtEpochMs;
        policyPayload.unlockDurationHours = unlockDurationHours;
        policyPayload.offlineAutoLock = true;
      }

      const cryptoBundle = encryptPayloadAes256Gcm({
        plaintextJson: JSON.stringify(policyPayload),
        packageName,
        userId,
        deviceId,
      });

      let fcmSent = false;
      let fcmNote =
        'No device FCM token registered yet; queued for WorkManager check-in.';

      if (fcmToken && adminMessaging) {
        try {
          const fcmData: Record<string, string> = {
            command: commandType,
            commandType,
            deviceId,
            userId,
            noticeText,
            encrypted_payload: cryptoBundle.encryptedPayload,
            iv: cryptoBundle.iv,
          };
          if (
            commandType === 'UNLOCK' &&
            unlockedAtEpochMs !== undefined &&
            lockAtEpochMs !== undefined &&
            unlockDurationHours !== undefined
          ) {
            fcmData.unlockedAtEpochMs = String(unlockedAtEpochMs);
            fcmData.lockAtEpochMs = String(lockAtEpochMs);
            fcmData.nextDueDateEpochMs = String(lockAtEpochMs);
            fcmData.unlockDurationHours = String(unlockDurationHours);
            fcmData.offlineAutoLock = 'true';
          }
          await adminMessaging.send({
            token: fcmToken,
            data: fcmData,
            android: {
              priority: 'high',
            },
          });
          fcmSent = true;
          fcmNote = 'High-priority data-only FCM push accepted.';
        } catch (err) {
          logServerError('commands.dispatch.fcm_send', err, req);
          const msg = err instanceof Error ? err.message : String(err);
          fcmNote = `FCM dispatch pending (${msg}); queued as PENDING for WorkManager reconciliation.`;
        }
      }

      const queuedCmd: QueuedDeviceCommand = {
        commandId,
        command: commandType,
        commandType,
        deviceId,
        userId,
        noticeText,
        encrypted_payload: cryptoBundle.encryptedPayload,
        iv: cryptoBundle.iv,
        issuedAtEpochMs: Date.now(),
        ...(commandType === 'UNLOCK' &&
        unlockedAtEpochMs !== undefined &&
        lockAtEpochMs !== undefined &&
        unlockDurationHours !== undefined
          ? {
              unlockedAtEpochMs,
              lockAtEpochMs,
              nextDueDateEpochMs: lockAtEpochMs,
              unlockDurationHours,
              offlineAutoLock: true,
            }
          : {}),
      };
      const existingQueue = pendingCommandsByDevice.get(deviceId) || [];
      existingQueue.push(queuedCmd);
      if (existingQueue.length > 20) {
        existingQueue.shift();
      }
      pendingCommandsByDevice.set(deviceId, existingQueue);

      res.json({
        ok: true,
        commandId,
        fcmSent,
        fcmNote,
        firestoreWritten: false,
        encryptedPayload: cryptoBundle.encryptedPayload,
        payloadIv: cryptoBundle.iv,
        payloadDigest: cryptoBundle.digest,
        unlockedAtEpochMs: unlockedAtEpochMs ?? null,
        lockAtEpochMs: lockAtEpochMs ?? null,
        nextDueDateEpochMs: lockAtEpochMs ?? null,
        unlockDurationHours: unlockDurationHours ?? null,
      });
    }),
  );

  app.post(
    '/api/payhero/stk-push',
    asyncRoute(verifyFirebaseCaller),
    asyncRoute(async (req: AuthenticatedRequest, res: Response) => {
      const headers = getPayHeroHeaders();
      const channelId = Number(process.env.PAYHERO_CHANNEL_ID);
      if (!headers || !Number.isFinite(channelId) || channelId <= 0) {
        res.status(503).json({
          error:
            'PayHero credentials are not configured. Set PAYHERO_BASIC_AUTH_TOKEN and PAYHERO_CHANNEL_ID in server environment variables.',
        });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const rawPhone =
        typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
      const phoneNumber = rawPhone.replace(/[\s\-+]/g, '');
      const contractId =
        typeof body.contractId === 'string' ? body.contractId.trim() : '';
      const customerName =
        typeof body.customerName === 'string' ? body.customerName.trim() : '';
      const amountCents = Number(body.amountCents);

      if (
        !/^(?:254[17]\d{8}|0[17]\d{8})$/.test(phoneNumber) ||
        contractId.length < 3 ||
        contractId.length > 64 ||
        !Number.isInteger(amountCents) ||
        amountCents < 100
      ) {
        res.status(400).json({
          error:
            'Invalid STK Push payload. Use a Kenyan phone number (07XXXXXXXX, 01XXXXXXXX, or 2547XXXXXXXX), valid contractId, and amount >= KES 1.',
        });
        return;
      }

      const amountKes = Math.round(amountCents / 100);
      const inferredHost = req.get('host')
        ? `${req.protocol}://${req.get('host')}`
        : '';
      const baseAppUrl =
        process.env.APP_URL?.trim() ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
        inferredHost;
      const callbackUrl =
        process.env.PAYHERO_CALLBACK_URL?.trim() ||
        (baseAppUrl
          ? `${baseAppUrl.replace(/\/$/, '')}/api/payhero/webhook`
          : undefined);

      try {
        const payheroRes = await fetch(`${PAYHERO_BASE_URL}/payments`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            amount: amountKes,
            phone_number: phoneNumber,
            channel_id: channelId,
            provider: 'm-pesa',
            external_reference: contractId,
            customer_name: customerName || contractId,
            ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          }),
        });

        const rawText = await payheroRes.text();
        let data: Record<string, unknown> = {};
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          data = { raw: rawText };
        }

        if (!payheroRes.ok) {
          const reason =
            (typeof data.error_message === 'string' && data.error_message) ||
            (typeof data.message === 'string' && data.message) ||
            (typeof data.error === 'string' && data.error) ||
            (typeof data.detail === 'string' && data.detail) ||
            (typeof data.raw === 'string' && data.raw.slice(0, 200)) ||
            `HTTP ${payheroRes.status}`;
          res.status(payheroRes.status).json({
            error: `PayHero rejected STK Push (${payheroRes.status}): ${reason}`,
            details: data,
            ...(payheroRes.status >= 500 ? { requestId: req.requestId ?? null } : {}),
          });
          return;
        }
        const stkRef =
          (typeof data.reference === 'string' && data.reference.trim()) ||
          (typeof data.CheckoutRequestID === 'string' &&
            data.CheckoutRequestID.trim()) ||
          '';
        if (stkRef) {
          if (latestStkRefByContract.size >= 500) {
            const oldestKey = latestStkRefByContract.keys().next().value;
            if (oldestKey) latestStkRefByContract.delete(oldestKey);
          }
          latestStkRefByContract.set(contractId, stkRef);
        }
        res.json({ ok: true, payhero: data });
      } catch (err) {
        logServerError('payhero.stk_push', err, req);
        res.status(502).json({
          error:
            err instanceof Error
              ? `PayHero API request failed: ${err.message}`
              : 'PayHero API request failed.',
          requestId: req.requestId ?? null,
        });
      }
    }),
  );

  app.get(
    '/api/payhero/channels',
    asyncRoute(verifyFirebaseCaller),
    asyncRoute(async (req: AuthenticatedRequest, res: Response) => {
      const headers = getPayHeroHeaders();
      if (!headers) {
        res.status(503).json({
          error:
            'PayHero credentials are not configured. Set PAYHERO_BASIC_AUTH_TOKEN in server environment variables.',
        });
        return;
      }
      try {
        const upstream = await fetch(
          `${PAYHERO_BASE_URL}/payment_channels?is_active=true`,
          { method: 'GET', headers },
        );
        const rawText = await upstream.text();
        let data: Record<string, unknown> = {};
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          data = { raw: rawText.slice(0, 300) };
        }
        if (!upstream.ok) {
          const reason =
            (typeof data.error_message === 'string' && data.error_message) ||
            (typeof data.message === 'string' && data.message) ||
            `HTTP ${upstream.status}`;
          res.status(upstream.status).json({
            error: `PayHero channels lookup failed: ${reason}`,
            details: data,
            ...(upstream.status >= 500 ? { requestId: req.requestId ?? null } : {}),
          });
          return;
        }
        res.json({
          ok: true,
          configuredChannelId: Number(process.env.PAYHERO_CHANNEL_ID) || null,
          channels: data,
        });
      } catch (err) {
        logServerError('payhero.channels', err, req);
        res.status(502).json({
          error:
            err instanceof Error
              ? `PayHero channels request failed: ${err.message}`
              : 'PayHero channels request failed.',
          requestId: req.requestId ?? null,
        });
      }
    }),
  );

  app.get(
    '/api/payhero/transaction-status',
    asyncRoute(verifyFirebaseCaller),
    asyncRoute(async (req: AuthenticatedRequest, res: Response) => {
      const headers = getPayHeroHeaders();
      if (!headers) {
        res.status(503).json({
          error:
            'PayHero credentials are not configured. Set PAYHERO_BASIC_AUTH_TOKEN in server environment variables.',
        });
        return;
      }

      const reference =
        typeof req.query.reference === 'string'
          ? req.query.reference.trim()
          : '';
      if (!reference || reference.length > 128) {
        res
          .status(400)
          .json({ error: 'Valid reference query parameter required.' });
        return;
      }

      try {
        const upstream = await fetch(
          `${PAYHERO_BASE_URL}/transaction-status?reference=${encodeURIComponent(reference)}`,
          { method: 'GET', headers },
        );
        const rawText = await upstream.text();
        let data: Record<string, unknown> = {};
        try {
          data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          data = { raw: rawText.slice(0, 300) };
        }
        if (!upstream.ok) {
          res.status(upstream.status).json({
            error: 'PayHero transaction-status check failed.',
            details: data,
            ...(upstream.status >= 500 ? { requestId: req.requestId ?? null } : {}),
          });
          return;
        }
        const parsed = parsePayHeroStatusPayload(data, reference);
        res.json({
          ok: true,
          ...parsed,
          status: data,
        });
      } catch (err) {
        logServerError('payhero.transaction_status', err, req);
        res.status(502).json({
          error:
            err instanceof Error
              ? `PayHero status request failed: ${err.message}`
              : 'PayHero status request failed.',
          requestId: req.requestId ?? null,
        });
      }
    }),
  );

  app.post('/api/payhero/webhook', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const responseData =
      typeof body.response === 'object' && body.response !== null
        ? (body.response as Record<string, unknown>)
        : body;

    const externalRef = String(
      responseData.ExternalReference ||
        responseData.external_reference ||
        body.external_reference ||
        '',
    ).trim();
    const statusStr = String(
      responseData.Status || responseData.status || body.status || '',
    ).toUpperCase();
    const amountKes = Number(
      responseData.Amount ?? responseData.amount ?? body.amount ?? 0,
    );
    const mpesaReceipt = String(
      responseData.MpesaReceiptNumber ||
        responseData.mpesa_receipt_number ||
        responseData.CheckoutRequestID ||
        `PH_${Date.now()}`,
    )
      .trim()
      .slice(0, 64);
    const msisdn = String(
      responseData.Phone || responseData.phone_number || '',
    )
      .trim()
      .slice(0, 32);

    if (
      externalRef.length < 3 ||
      externalRef.length > 64 ||
      !Number.isFinite(amountKes) ||
      amountKes <= 0 ||
      amountKes > 10_000_000
    ) {
      res.status(400).json({
        error:
          'Invalid PayHero webhook payload: missing external_reference or valid amount.',
      });
      return;
    }

    const isSuccess =
      statusStr === 'SUCCESS' ||
      statusStr === 'COMPLETED' ||
      responseData.ResultCode === 0;
    if (!isSuccess) {
      res.json({ ok: true, ignored: true, reason: `Status=${statusStr}` });
      return;
    }

    const amountCents = Math.min(1_000_000_000, Math.round(amountKes * 100));
    const alreadyQueued = pendingWebhookQueue.some(
      (item) =>
        item.externalReference === externalRef &&
        item.mpesaReceipt === mpesaReceipt,
    );

    if (!alreadyQueued) {
      if (pendingWebhookQueue.length >= MAX_PENDING_WEBHOOKS) {
        pendingWebhookQueue.shift();
      }
      pendingWebhookQueue.push({
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        externalReference: externalRef,
        amountCents,
        mpesaReceipt,
        msisdn,
        receivedAtMs: Date.now(),
      });
    }

    res.json({
      ok: true,
      queued: true,
      external_reference: externalRef,
      amountCents,
      mpesaReceipt,
    });
  });

  app.get(
    '/api/payhero/pending-webhooks',
    asyncRoute(verifyFirebaseCaller),
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({ ok: true, items: pendingWebhookQueue });
    },
  );

  app.post(
    '/api/payhero/pending-webhooks/ack',
    asyncRoute(verifyFirebaseCaller),
    (req: AuthenticatedRequest, res: Response) => {
      const body = req.body as { ids?: unknown };
      const ids = Array.isArray(body.ids)
        ? new Set(body.ids.filter((x): x is string => typeof x === 'string'))
        : new Set<string>();
      for (let i = pendingWebhookQueue.length - 1; i >= 0; i -= 1) {
        if (ids.has(pendingWebhookQueue[i].id)) {
          pendingWebhookQueue.splice(i, 1);
        }
      }
      res.json({ ok: true, remaining: pendingWebhookQueue.length });
    },
  );

  app.get(
    '/api/payhero/agent-verify',
    asyncRoute(async (req: AuthenticatedRequest, res: Response) => {
    const headers = getPayHeroHeaders();
    if (!headers) {
      res.status(503).json({
        ok: false,
        paid: false,
        state: 'UNCONFIGURED',
        error: 'PayHero credentials are not configured on the server.',
      });
      return;
    }
    const reference =
      typeof req.query.reference === 'string' ? req.query.reference.trim() : '';
    if (!SAFE_REF_RE.test(reference)) {
      res.status(400).json({
        ok: false,
        paid: false,
        state: 'INVALID_REFERENCE',
        error: 'Invalid reference format.',
      });
      return;
    }

    const webhookMatch = pendingWebhookQueue.find(
      (item) =>
        item.externalReference.toLowerCase() === reference.toLowerCase() ||
        item.mpesaReceipt.toLowerCase() === reference.toLowerCase(),
    );
    if (webhookMatch) {
      res.json({
        ok: true,
        state: 'SUCCESS',
        paid: true,
        failed: false,
        pending: false,
        amountKes: webhookMatch.amountCents / 100,
        externalReference: webhookMatch.externalReference,
        receipt: webhookMatch.mpesaReceipt,
      });
      return;
    }

    const lookupRef = latestStkRefByContract.get(reference) || reference;
    try {
      const upstream = await fetch(
        `${PAYHERO_BASE_URL}/transaction-status?reference=${encodeURIComponent(lookupRef)}`,
        { method: 'GET', headers },
      );
      const rawText = await upstream.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        data = { raw: rawText.slice(0, 300) };
      }

      if (upstream.status === 404) {
        res.json({
          ok: true,
          state: 'NOT_FOUND',
          paid: false,
          failed: false,
          pending: false,
          amountKes: 0,
          externalReference: reference,
          receipt: '',
          message:
            'No confirmed PayHero STK transaction found for this reference yet.',
          status: data,
        });
        return;
      }

      if (!upstream.ok) {
        if (upstream.status >= 500) {
          logServerError(
            'payhero.agent_verify.upstream_5xx',
            new Error(`PayHero upstream returned HTTP ${upstream.status}`),
            req,
          );
        }
        res.status(upstream.status).json({
          ok: false,
          paid: false,
          state: 'UPSTREAM_ERROR',
          status: data,
          ...(upstream.status >= 500 ? { requestId: req.requestId ?? null } : {}),
        });
        return;
      }
      const parsed = parsePayHeroStatusPayload(data, lookupRef);
      res.json({
        ok: true,
        ...parsed,
        status: data,
      });
    } catch (err) {
      logServerError('payhero.agent_verify', err, req);
      res.status(502).json({
        ok: false,
        paid: false,
        state: 'UPSTREAM_UNREACHABLE',
        error:
          err instanceof Error
            ? `PayHero verify failed: ${err.message}`
            : 'PayHero verify failed.',
        requestId: req.requestId ?? null,
      });
    }
  }),
  );

  app.post('/api/devices/check-in', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawUserId =
      typeof body.userId === 'string'
        ? body.userId
        : typeof body.ownerUid === 'string'
          ? body.ownerUid
          : '';
    const userId = rawUserId.trim();
    const deviceId =
      typeof body.deviceId === 'string' ? body.deviceId.trim() : '';

    if (!SAFE_ID_RE.test(deviceId)) {
      res.status(400).json({ error: 'Valid deviceId is required.' });
      return;
    }

    const rawBattery = Number(body.batteryPct ?? body.battery_pct);
    const batteryPct =
      Number.isFinite(rawBattery) && rawBattery >= 0 && rawBattery <= 100
        ? Math.round(rawBattery)
        : undefined;
    const rawNetwork = body.networkType ?? body.network_type;
    const networkType =
      typeof rawNetwork === 'string'
        ? rawNetwork.trim().slice(0, 32)
        : undefined;
    const rawSim = body.simState ?? body.sim_state;
    const simState =
      typeof rawSim === 'string' ? rawSim.trim().slice(0, 32) : undefined;
    const rawOwner = body.deviceOwnerActive ?? body.device_owner_active;
    const deviceOwnerActive =
      typeof rawOwner === 'boolean' ? rawOwner : undefined;
    const rawFp = body.publicKeyFingerprint ?? body.public_key_fingerprint;
    const publicKeyFingerprint =
      typeof rawFp === 'string' ? rawFp.trim().slice(0, 128) : undefined;
    const rawFcm = body.fcmToken ?? body.fcm_token;
    const fcmToken =
      typeof rawFcm === 'string' ? rawFcm.trim().slice(0, 512) : undefined;
    const hasSig = Boolean(
      (typeof body.signature === 'string' && body.signature.trim()) ||
        (typeof body.p256Signature === 'string' && body.p256Signature.trim()),
    );

    if (SAFE_ID_RE.test(userId)) {
      const idx = pendingCheckInQueue.findIndex(
        (c) => c.userId === userId && c.deviceId === deviceId,
      );
      const entry: PendingAgentCheckIn = {
        id: `chk_${crypto.randomBytes(6).toString('hex')}`,
        userId,
        deviceId,
        batteryPct,
        networkType,
        simState,
        deviceOwnerActive,
        publicKeyFingerprint,
        fcmToken,
        p256Verified: hasSig,
        receivedAtMs: Date.now(),
      };
      if (idx >= 0) {
        pendingCheckInQueue[idx] = entry;
      } else {
        if (pendingCheckInQueue.length >= MAX_PENDING_WEBHOOKS) {
          pendingCheckInQueue.shift();
        }
        pendingCheckInQueue.push(entry);
      }
    }

    const queuedCommands = pendingCommandsByDevice.get(deviceId) || [];
    pendingCommandsByDevice.delete(deviceId);

    res.json({
      ok: true,
      accepted: true,
      deviceId,
      receivedAtEpochMs: Date.now(),
      commands: queuedCommands,
      pendingCommand:
        queuedCommands.length > 0
          ? queuedCommands[queuedCommands.length - 1]
          : null,
    });
  });

  app.get(
    '/api/devices/pending-checkins',
    asyncRoute(verifyFirebaseCaller),
    (req: AuthenticatedRequest, res: Response) => {
      const caller = req.decodedToken!;
      const isSuperAdmin =
        Boolean(caller.email) &&
        caller.email_verified === true &&
        SUPER_ADMIN_EMAILS.has(caller.email!.toLowerCase());
      const visible = pendingCheckInQueue.filter(
        (item) => item.userId === caller.uid || isSuperAdmin,
      );
      res.json({ ok: true, items: visible });
    },
  );

  app.post(
    '/api/devices/pending-checkins/ack',
    asyncRoute(verifyFirebaseCaller),
    (req: AuthenticatedRequest, res: Response) => {
      const caller = req.decodedToken!;
      const isSuperAdmin =
        Boolean(caller.email) &&
        caller.email_verified === true &&
        SUPER_ADMIN_EMAILS.has(caller.email!.toLowerCase());
      const body = req.body as { ids?: unknown };
      const ids = Array.isArray(body.ids)
        ? new Set(body.ids.filter((x): x is string => typeof x === 'string'))
        : new Set<string>();
      for (let i = pendingCheckInQueue.length - 1; i >= 0; i -= 1) {
        const item = pendingCheckInQueue[i];
        if (ids.has(item.id) && (item.userId === caller.uid || isSuperAdmin)) {
          pendingCheckInQueue.splice(i, 1);
        }
      }
      res.json({ ok: true });
    },
  );

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const diagReq = req as DiagnosticRequest;
    logServerError('express.unhandled_error', err, diagReq);
    if (!res.headersSent) {
      const isMalformedJson =
        typeof err === 'object' &&
        err !== null &&
        (err as { type?: unknown }).type === 'entity.parse.failed';
      if (isMalformedJson) {
        res.status(400).json({
          ok: false,
          error: 'Invalid JSON request body.',
          requestId: diagReq.requestId ?? null,
        });
        return;
      }
      res.status(500).json({
        ok: false,
        error: 'Internal server error.',
        requestId: diagReq.requestId ?? null,
      });
    }
  });

  return app;
}

const app = createApiApp();

export default app;
