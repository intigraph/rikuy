import {creationOptions} from '../model.mjs';

export function parseFlags(raw) {
  if (!(raw instanceof ArrayBuffer) || raw.byteLength < 37 || raw.byteLength > 4096) throw new Error('Malformed authenticator data');
  const flags = new Uint8Array(raw)[32];
  return {UP: Number(Boolean(flags & 1)), UV: Number(Boolean(flags & 4)), BE: Number(Boolean(flags & 8)), BS: Number(Boolean(flags & 16)), AT: Number(Boolean(flags & 64))};
}
export function availability(environment) {
  if (environment.secure !== true) throw new Error('A secure context (HTTPS) is required.');
  if (typeof environment.credentials?.create !== 'function' || !environment.webauthn) throw new Error('WebAuthn is unavailable in this browser.');
}
export async function probe(environment) {
  availability(environment);
  const options = creationOptions({rpId: environment.hostname}, environment.crypto);
  const credential = await environment.credentials.create(options);
  if (!credential) throw new Error('Credential creation was cancelled.');
  if (typeof credential.response?.getAuthenticatorData !== 'function') throw new Error('Authenticator data export is unavailable. Result UNKNOWN.');
  const flags = parseFlags(credential.response.getAuthenticatorData());
  const verdict = flags.BE ? `SYNCED: BE=1 (BS=${flags.BS}). This device's passkey would be refused` : flags.BS ? 'UNKNOWN: BE=0, BS=1 is inconsistent. This credential would be refused.' : 'DEVICE-BOUND: BE=0, BS=0. Option B works on this device';
  return {verdict, flags, authenticatorAttachment: credential.authenticatorAttachment ?? 'UNKNOWN', transports: typeof credential.response.getTransports === 'function' ? credential.response.getTransports() : 'UNKNOWN', userAgent: environment.userAgent};
}

if (typeof document !== 'undefined') {
  const button = document.querySelector('button');
  const status = document.querySelector('[role="status"]');
  const details = document.querySelector('textarea');
  const environment = {secure: globalThis.isSecureContext, hostname: location.hostname, credentials: navigator.credentials, webauthn: typeof PublicKeyCredential !== 'undefined', crypto: globalThis.crypto, userAgent: navigator.userAgent};
  try { availability(environment); button.disabled = false; status.textContent = 'Ready. Run one throwaway credential probe.'; }
  catch (error) { status.textContent = error.message; }
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Waiting for your authenticator…';
    try {
      const result = await probe(environment);
      status.textContent = result.verdict;
      details.value = JSON.stringify(result, null, 2);
    } catch (error) { status.textContent = `No result: ${error.message}`; }
  });
}
