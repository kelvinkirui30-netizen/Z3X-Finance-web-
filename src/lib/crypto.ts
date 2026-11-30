export interface PairingTokenInput {
  code: string;
  deviceId: string;
  ownerUid: string;
  contractId: string;
  customerName: string;
  customerPhone: string;
  carePhone: string;
  depositCents: number;
  loanCents: number;
  dailyCents: number;
  paidCents: number;
}

export interface ProvisioningQrInput {
  componentName: string;
  signatureChecksum: string;
  downloadLocation: string;
  lenderName: string;
  contractId: string;
  pairingCode: string;
  customerCarePhone: string;
  customerName: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64UrlNoPad(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateRandomPairingCode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  let result = 'Z3X';
  for (let i = 3; i < length; i += 1) {
    result += alphabet[array[i] % alphabet.length];
  }
  return result;
}

export function generateSafeDocId(prefix = 'dev'): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${bytesToHex(bytes)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateSignedPairingToken(
  input: PairingTokenInput,
): Promise<{
  token: string;
  sig: string;
  canonicalString: string;
  payload: PairingTokenInput & { sig: string };
}> {
  const canonicalString = [
    input.code,
    input.deviceId,
    input.ownerUid,
    input.contractId,
    input.depositCents,
    input.loanCents,
    input.dailyCents,
    input.paidCents,
  ].join('|');

  const fullHash = await sha256Hex(canonicalString);
  const sig = fullHash.slice(0, 16);

  const payload = {
    code: input.code,
    deviceId: input.deviceId,
    ownerUid: input.ownerUid,
    contractId: input.contractId,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    carePhone: input.carePhone,
    depositCents: input.depositCents,
    loanCents: input.loanCents,
    dailyCents: input.dailyCents,
    paidCents: input.paidCents,
    sig,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const token = `Z3X1:${bytesToBase64UrlNoPad(jsonBytes)}`;

  return { token, sig, canonicalString, payload };
}

export function buildEnterpriseProvisioningJson(input: ProvisioningQrInput): string {
  const payload = {
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME': input.componentName,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM': input.signatureChecksum,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION': input.downloadLocation,
    'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED': true,
    'android.app.extra.PROVISIONING_SKIP_ENCRYPTION': false,
    'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': {
      lender_name: input.lenderName,
      contract_id: input.contractId,
      pairing_code: input.pairingCode,
      customer_care_phone: input.customerCarePhone,
      customer_name: input.customerName,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function getStaffReleaseCode(pairingCode: string): string {
  return `REL-${pairingCode.trim().toUpperCase()}`;
}
