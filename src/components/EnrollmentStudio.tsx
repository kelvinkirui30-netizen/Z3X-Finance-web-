import { useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import {
  buildEnterpriseProvisioningJson,
  generateRandomPairingCode,
  generateSafeDocId,
  generateSignedPairingToken,
  getStaffReleaseCode,
} from '../lib/crypto';
import { formatKES, formatTimestampMs, kesToCents } from '../lib/format';
import {
  createDeviceAndPairingCode,
  revokePairingCode,
} from '../services/firestoreService';
import {
  DEVICE_ADMIN_COMPONENTS,
  FIELD_LIMITS,
  type PairingCodeRecord,
  type StaffRole,
} from '../types/z3x';
import { QrCodeCanvas } from './QrCodeCanvas';

interface EnrollmentStudioProps {
  userId: string | null;
  actorEmail: string;
  actorRole: StaffRole;
  isConnected: boolean;
  pairingCodes: PairingCodeRecord[];
  onEnrolledSuccess?: () => void;
}

interface GeneratedArtifact {
  pairingCode: string;
  releaseCode: string;
  deviceId: string;
  z3xToken: string;
  sigHex: string;
  canonicalString: string;
  enterpriseQrJson: string;
  savedToFirestore: boolean;
}

export function EnrollmentStudio({
  userId,
  actorEmail,
  actorRole,
  isConnected,
  pairingCodes,
  onEnrolledSuccess,
}: EnrollmentStudioProps) {
  const [deviceName, setDeviceName] = useState('Samsung Galaxy A15');
  const [imeiLast4, setImeiLast4] = useState('4829');
  const [contractId, setContractId] = useState(
    `Z3X-2026-${Math.floor(1000 + Math.random() * 9000)}`,
  );
  const [lenderName, setLenderName] = useState('Z3X Mobile Finance');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('+2547');
  const [customerCarePhone, setCustomerCarePhone] = useState('+254700000333');
  const [depositKes, setDepositKes] = useState('4500');
  const [loanKes, setLoanKes] = useState('22500');
  const [dailyKes, setDailyKes] = useState('250');
  const [paidKes, setPaidKes] = useState('4500');

  const [packageFlavor, setPackageFlavor] = useState<'PRODUCTION' | 'DEBUG'>(
    'PRODUCTION',
  );
  const [apkDownloadUrl, setApkDownloadUrl] = useState(
    import.meta.env.VITE_DEFAULT_APK_DOWNLOAD_URL ||
      'https://cdn.z3xfinance.co.ke/agent/z3x-finguard-release.apk',
  );
  const [signatureChecksum, setSignatureChecksum] = useState(
    import.meta.env.VITE_DEFAULT_APK_SIGNATURE_CHECKSUM ||
      'REPLACE_WITH_APK_SIGNING_CERT_SHA256_BASE64URL',
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [artifact, setArtifact] = useState<GeneratedArtifact | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedImei = imeiLast4.trim();
    const trimmedContract = contractId.trim();
    const trimmedCustomer = customerName.trim();
    const trimmedPhone = customerPhone.trim();
    const trimmedCare = customerCarePhone.trim();

    if (deviceName.trim().length < 1 || deviceName.trim().length > FIELD_LIMITS.DEVICE_NAME_MAX) {
      setErrorMsg('Device model name must be 1–80 characters.');
      return;
    }
    if (!/^\d{4}$/.test(trimmedImei)) {
      setErrorMsg('IMEI Last 4 must be exactly 4 digits.');
      return;
    }
    if (
      trimmedContract.length < FIELD_LIMITS.CONTRACT_ID_MIN ||
      trimmedContract.length > FIELD_LIMITS.CONTRACT_ID_MAX
    ) {
      setErrorMsg('Contract ID must be 3–64 characters.');
      return;
    }
    if (trimmedCustomer.length < 1 || trimmedCustomer.length > FIELD_LIMITS.CUSTOMER_NAME_MAX) {
      setErrorMsg('Customer name is required (max 80 chars).');
      return;
    }
    if (trimmedPhone.length < FIELD_LIMITS.PHONE_MIN || trimmedPhone.length > FIELD_LIMITS.PHONE_MAX) {
      setErrorMsg('Customer phone must be 4–32 characters.');
      return;
    }

    const depositCents = kesToCents(depositKes);
    const loanAmountCents = kesToCents(loanKes);
    const dailyInstallmentCents = kesToCents(dailyKes);
    const amountPaidCents = kesToCents(paidKes);

    if (loanAmountCents <= 0) {
      setErrorMsg('Total loan amount in KES must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const pairingCode = generateRandomPairingCode(8);
      const deviceId = generateSafeDocId('dev');
      const ownerUid = userId || 'PENDING_OWNER_UID';

      const signed = await generateSignedPairingToken({
        code: pairingCode,
        deviceId,
        ownerUid,
        contractId: trimmedContract,
        customerName: trimmedCustomer,
        customerPhone: trimmedPhone,
        carePhone: trimmedCare,
        depositCents,
        loanCents: loanAmountCents,
        dailyCents: dailyInstallmentCents,
        paidCents: amountPaidCents,
      });

      const enterpriseQrJson = buildEnterpriseProvisioningJson({
        componentName: DEVICE_ADMIN_COMPONENTS[packageFlavor],
        signatureChecksum: signatureChecksum.trim(),
        downloadLocation: apkDownloadUrl.trim(),
        lenderName: lenderName.trim(),
        contractId: trimmedContract,
        pairingCode,
        customerCarePhone: trimmedCare,
        customerName: trimmedCustomer,
      });

      let savedToFirestore = false;
      if (isConnected && userId) {
        await createDeviceAndPairingCode({
          userId,
          deviceId,
          deviceName: deviceName.trim(),
          imeiLast4: trimmedImei,
          contractId: trimmedContract,
          lenderName: lenderName.trim(),
          customerName: trimmedCustomer,
          customerPhone: trimmedPhone,
          customerCarePhone: trimmedCare,
          depositCents,
          loanAmountCents,
          dailyInstallmentCents,
          amountPaidCents,
          pairingCode,
          actorEmail,
          actorRole,
        });
        savedToFirestore = true;
        onEnrolledSuccess?.();
      }

      setArtifact({
        pairingCode,
        releaseCode: getStaffReleaseCode(pairingCode),
        deviceId,
        z3xToken: signed.token,
        sigHex: signed.sig,
        canonicalString: signed.canonicalString,
        enterpriseQrJson,
        savedToFirestore,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to generate enrollment.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Enrollment Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-6 bg-[#111827] border border-slate-800/80 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Enroll Financed Device & Contract
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Outputs a SHA-256 signed Z3X1 pairing token and Android Enterprise 6-tap provisioning QR.
              </p>
            </div>
            <Smartphone className="w-5 h-5 text-emerald-400 shrink-0" />
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Device Model
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                IMEI Last 4 Digits
              </label>
              <input
                type="text"
                required
                maxLength={4}
                pattern="\d{4}"
                value={imeiLast4}
                onChange={(e) => setImeiLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Contract ID (M-Pesa BillRef)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={64}
                  value={contractId}
                  onChange={(e) => setContractId(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
                />
                <button
                  type="button"
                  title="Generate new contract ID"
                  onClick={() =>
                    setContractId(
                      `Z3X-2026-${Math.floor(1000 + Math.random() * 9000)}`,
                    )
                  }
                  className="px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-300 shrink-0"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Lender Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={lenderName}
                onChange={(e) => setLenderName(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Customer Full Name
              </label>
              <input
                type="text"
                required
                maxLength={80}
                placeholder="e.g. Amina Wanjiku"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Customer Phone
              </label>
              <input
                type="tel"
                required
                maxLength={32}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Customer Care Dialer Phone (shown on Kiosk Lockout Screen)
              </label>
              <input
                type="tel"
                required
                maxLength={32}
                value={customerCarePhone}
                onChange={(e) => setCustomerCarePhone(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500 min-h-[42px]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80">
            <div className="text-xs font-medium text-slate-300 mb-3">
              Financing Terms (KES — stored as immutable integer cents)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Deposit (KES)
                </label>
                <input
                  type="number"
                  min={0}
                  value={depositKes}
                  onChange={(e) => setDepositKes(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Total Loan (KES)
                </label>
                <input
                  type="number"
                  min={1}
                  value={loanKes}
                  onChange={(e) => setLoanKes(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Daily Rate (KES)
                </label>
                <input
                  type="number"
                  min={0}
                  value={dailyKes}
                  onChange={(e) => setDailyKes(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Paid Now (KES)
                </label>
                <input
                  type="number"
                  min={0}
                  value={paidKes}
                  onChange={(e) => setPaidKes(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 min-h-[40px]"
                />
              </div>
            </div>
            <div className="mt-2 text-xs text-slate-400 font-mono tabular-nums">
              Preview: Loan {formatKES(kesToCents(loanKes))} · Daily{' '}
              {formatKES(kesToCents(dailyKes))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Android DPC Package Target
              </span>
              <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
                {(['PRODUCTION', 'DEBUG'] as const).map((flav) => (
                  <button
                    key={flav}
                    type="button"
                    onClick={() => setPackageFlavor(flav)}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                      packageFlavor === flav
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {flav === 'PRODUCTION' ? 'com.dom.manager' : 'Debug DPC'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  APK Download URL (for Hello-Screen Provisioning QR)
                </label>
                <input
                  type="url"
                  value={apkDownloadUrl}
                  onChange={(e) => setApkDownloadUrl(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Signing Certificate SHA-256 Checksum (Base64Url)
                </label>
                <input
                  type="text"
                  value={signatureChecksum}
                  onChange={(e) => setSignatureChecksum(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 min-h-[40px]"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold disabled:opacity-50 transition-colors min-h-[44px]"
          >
            <QrCode className="w-4 h-4" />
            {submitting
              ? 'Generating Provisioning Kit...'
              : isConnected && userId
                ? 'Enroll Device & Generate Provisioning Kit'
                : 'Generate Signed Z3X1 Token & Enterprise QR'}
          </button>
        </form>

        {/* Output Panel */}
        <div className="xl:col-span-6 space-y-6">
          {!artifact ? (
            <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-slate-800/70 border border-slate-700/60 flex items-center justify-center mx-auto text-slate-300">
                <KeyRound className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-slate-100">
                Provisioning Artifacts Ready to Generate
              </h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Fill out the borrower and financing terms on the left to compute a signed <span className="font-mono text-slate-300">Z3X1:</span> onboarding token and an Android Enterprise 6-tap factory welcome QR code.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Summary & Codes */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {artifact.savedToFirestore
                        ? 'Enrolled in Firestore & Provisioning Kit Ready'
                        : 'Offline Provisioning Kit Generated'}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-400">
                    {artifact.deviceId}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5">
                    <div className="text-[11px] text-slate-400">
                      One-Time Pairing Code
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-lg font-semibold text-emerald-400 tracking-wider">
                        {artifact.pairingCode}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy('code', artifact.pairingCode)
                        }
                        className="p-1.5 text-slate-400 hover:text-slate-100 rounded"
                        aria-label="Copy pairing code"
                      >
                        {copiedKey === 'code' ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5">
                    <div className="text-[11px] text-slate-400">
                      Authorized Local Staff Release Code
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-lg font-semibold text-sky-400 tracking-wider">
                        {artifact.releaseCode}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy('rel', artifact.releaseCode)
                        }
                        className="p-1.5 text-slate-400 hover:text-slate-100 rounded"
                        aria-label="Copy release code"
                      >
                        {copiedKey === 'rel' ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Z3X1 Signed Pairing Token + QR */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      1. Z3X1 Signed Pairing Token
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Scan or paste into the Z3X Finance Agent onboarding screen (SHA-256 sig: <span className="font-mono text-slate-300">{artifact.sigHex}</span>).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('z3x1', artifact.z3xToken)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-200 shrink-0 min-h-[38px]"
                  >
                    {copiedKey === 'z3x1' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy Token
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                  <div className="md:col-span-5 flex justify-center">
                    <QrCodeCanvas
                      value={artifact.z3xToken}
                      title="Z3X1 Signed Pairing Token QR"
                      fileName={`z3x1-${artifact.pairingCode}`}
                      size={185}
                    />
                  </div>
                  <div className="md:col-span-7 space-y-2">
                    <textarea
                      readOnly
                      rows={5}
                      value={artifact.z3xToken}
                      className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg p-3 text-xs font-mono text-emerald-300 break-all focus:outline-none"
                    />
                    <div className="text-[11px] font-mono text-slate-500 break-all">
                      Canonical: {artifact.canonicalString}
                    </div>
                  </div>
                </div>
              </div>

              {/* Android Enterprise 6-Tap Hello-Screen QR */}
              <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      2. Android Enterprise Hello-Screen Provisioning QR
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Tap a factory-wiped Android welcome screen 6 times and scan to provision Device Owner automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy('ent', artifact.enterpriseQrJson)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-200 shrink-0 min-h-[38px]"
                  >
                    {copiedKey === 'ent' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy JSON
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                  <div className="md:col-span-5 flex justify-center">
                    <QrCodeCanvas
                      value={artifact.enterpriseQrJson}
                      title="Android Enterprise Provisioning QR"
                      fileName={`enterprise-qr-${artifact.pairingCode}`}
                      size={185}
                    />
                  </div>
                  <div className="md:col-span-7">
                    <pre className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-56">
                      {artifact.enterpriseQrJson}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active / Historical Pairing Codes */}
      {isConnected && userId && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              One-Time Enrollment Pairing Codes ({pairingCodes.length})
            </h3>
            <span className="text-xs text-slate-400">
              Expires automatically after 7 days
            </span>
          </div>
          {pairingCodes.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              No pairing codes issued in Firestore yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs text-slate-400 bg-[#0E1420]">
                    <th className="py-3 px-4">Pairing Code</th>
                    <th className="py-3 px-4">Release Code</th>
                    <th className="py-3 px-4">Contract & Customer</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Expires</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {pairingCodes.map((pc) => (
                    <tr key={pc.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-emerald-400">
                        {pc.code}
                      </td>
                      <td className="py-3 px-4 font-mono text-sky-400 text-xs">
                        {getStaffReleaseCode(pc.code)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-200">{pc.customerName}</div>
                        <div className="text-xs font-mono text-slate-400">
                          {pc.contractId}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-mono font-medium ${
                            pc.status === 'ACTIVE'
                              ? 'text-emerald-400'
                              : pc.status === 'CONSUMED'
                                ? 'text-sky-400'
                                : 'text-slate-500'
                          }`}
                        >
                          {pc.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400">
                        {formatTimestampMs(pc.expiresAtEpochMs)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {pc.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() =>
                              void revokePairingCode({
                                userId,
                                codeId: pc.id,
                              })
                            }
                            className="px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/40 border border-red-900/50 rounded-lg"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
