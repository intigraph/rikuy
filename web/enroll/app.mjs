import {config} from './config.mjs';
import {admitted, createPublicCredential} from './model.mjs';
const button = document.querySelector('button');
const status = document.querySelector('[role="status"]');
const registration = document.querySelector('#registration');
const output = document.querySelector('textarea');
const fingerprint = document.querySelector('#fingerprint');
const environment = {origin: location.origin, secure: isSecureContext, credentials: navigator.credentials, crypto};
let enabled = false;
try {
  admitted(config, environment.origin, environment.secure);
  if (typeof environment.credentials?.create === 'function' && typeof PublicKeyCredential !== 'undefined') enabled = true;
  else status.textContent = 'This browser can’t create a signing key — try a browser that supports passkeys.';
}
catch { status.textContent = 'Setup is off here — ask the person setting up your account for the correct link.'; }
if (enabled) status.textContent = 'Choose “Create signing key” and follow the prompt on your device.';
button.disabled = !enabled;
button.addEventListener('click', async () => {
  if (!enabled) return;
  registration.hidden = true;
  button.disabled = true; output.value = ''; fingerprint.textContent = '';
  status.textContent = 'Follow the prompt on your device to finish creating the key.';
  try {
    const packet = await createPublicCredential(config, environment);
    output.value = JSON.stringify(packet, null, 2);
    fingerprint.textContent = packet.fingerprint;
    registration.hidden = false;
    status.textContent = 'Your key is not registered yet — share the public details below with the person setting up your account.';
  } catch {
    status.textContent = 'Your key was not registered — check your device for a saved key before trying again.';
  } finally { button.disabled = !enabled; }
});
