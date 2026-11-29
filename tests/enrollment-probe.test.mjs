import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFlags, probe} from '../web/enroll/probe/probe.mjs';
import {config} from '../web/enroll/config.mjs';
const authData = flags => { const data = new Uint8Array(37); data[32] = flags; return data.buffer; };

test('probe decodes device-bound and both synced backup states, and rejects malformed data', () => {
  for (const [flags, BE, BS] of [[0x45,0,0],[0x5d,1,1],[0x4d,1,0]]) {
    assert.deepEqual(parseFlags(authData(flags)), {UP:1, UV:1, BE, BS, AT:1});
  }
  for (const data of [null, new Uint8Array(37), new ArrayBuffer(32), new ArrayBuffer(4097)]) assert.throws(() => parseFlags(data), /Malformed/);
});

test('disabled enrollment probe creates once with exact shared options, no network or storage', async t => {
  let network = 0, storage = 0, calls = 0, random = 0;
  const forbiddenNetwork = () => { network++; throw new Error('Network forbidden'); };
  t.mock.method(globalThis, 'fetch', forbiddenNetwork);
  for (const name of ['XMLHttpRequest','localStorage','sessionStorage']) {
    const original = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,get() {
      if (name === 'XMLHttpRequest') return forbiddenNetwork;
      storage++; throw new Error('Storage forbidden');
    }});
    t.after(() => { if (original) Object.defineProperty(globalThis,name,original); else delete globalThis[name]; });
  }
  assert.equal(config.enabled, false);
  const environment = {secure:true, webauthn:true, hostname:'example.test', userAgent:'Synthetic browser',
    crypto:{getRandomValues(bytes) { return bytes.fill(++random); }},
    credentials:{async create(options) {
      calls++;
      assert.deepEqual(options, {publicKey:{
        challenge:new Uint8Array(32).fill(1), rp:{id:'example.test',name:'Signing credential'},
        user:{id:new Uint8Array(32).fill(2),name:'signing-operator',displayName:'Signing operator'},
        pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-8}],
        authenticatorSelection:{userVerification:'required',residentKey:'discouraged',requireResidentKey:false},
        attestation:'none',timeout:60000
      }});
      return {authenticatorAttachment:'platform',response:{getAuthenticatorData:()=>authData(0x45),getTransports:()=>['internal']}};
    }}};
  const result = await probe(environment);
  assert.equal(result.verdict, 'DEVICE-BOUND: BE=0, BS=0. Option B works on this device');
  assert.deepEqual(result.transports,['internal']);
  assert.equal(result.authenticatorAttachment,'platform');
  assert.equal(result.userAgent,'Synthetic browser');
  assert.equal(calls,1); assert.equal(random,2); assert.equal(network,0); assert.equal(storage,0);
});

test('probe reports synced credentials and unavailable diagnostics plainly', async () => {
  for (const [flags, BS] of [[0x4d,0],[0x5d,1]]) {
    const result = await probe({secure:true,webauthn:true,hostname:'example.test',crypto,userAgent:'Synthetic',credentials:{create:async()=>({response:{getAuthenticatorData:()=>authData(flags)}})}});
    assert.equal(result.verdict, `SYNCED: BE=1 (BS=${BS}). This device's passkey would be refused`);
    assert.equal(result.transports,'UNKNOWN'); assert.equal(result.authenticatorAttachment,'UNKNOWN');
  }
});

test('probe refuses insecure contexts or missing WebAuthn before creating', async () => {
  let calls=0;
  const environment={secure:true,webauthn:true,credentials:{create(){calls++;}}};
  await assert.rejects(probe({...environment,secure:false}),/secure context/);
  await assert.rejects(probe({...environment,webauthn:false}),/WebAuthn/);
  await assert.rejects(probe({...environment,credentials:{}}),/WebAuthn/);
  assert.equal(calls,0);
});
