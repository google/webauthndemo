/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import {
  COSEALG,
  cose,
  isoBase64URL,
  isoCBOR,
  isoUint8Array,
} from '@simplewebauthn/server/helpers';

import { sanitizeAuthenticationExtensions } from '../dist/libs/fallback.mjs';

const { COSECRV, COSEKEYS, COSEKTY } = cose;

function encodeDerInt(bytes) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start++;
  }
  const trimmed = bytes.slice(start);
  const needsZero = (trimmed[0] & 0x80) !== 0;
  const out = new Uint8Array(trimmed.length + (needsZero ? 1 : 0));
  if (needsZero) {
    out[0] = 0;
    out.set(trimmed, 1);
  } else {
    out.set(trimmed, 0);
  }
  return out;
}

function p1363ToDer(sig) {
  const bytes = new Uint8Array(sig);
  const half = bytes.length / 2;
  const r = encodeDerInt(bytes.slice(0, half));
  const s = encodeDerInt(bytes.slice(half));
  const seqLen = 2 + r.length + 2 + s.length;
  const headerLen = seqLen >= 128 ? 3 : 2;
  const der = new Uint8Array(headerLen + seqLen);
  let off = 0;
  der[off++] = 0x30;
  if (seqLen >= 128) {
    der[off++] = 0x81;
  }
  der[off++] = seqLen;
  der[off++] = 0x02;
  der[off++] = r.length;
  der.set(r, off);
  off += r.length;
  der[off++] = 0x02;
  der[off++] = s.length;
  der.set(s, off);
  return der;
}

async function makeEC2Key(alg) {
  const namedCurve = alg === COSEALG.ES256 ? 'P-256' : 'P-384';
  const crv = alg === COSEALG.ES256 ? COSECRV.P256 : COSECRV.P384;
  const hash = alg === COSEALG.ES256 ? 'SHA-256' : 'SHA-384';
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve },
    true,
    ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const map = new Map();
  map.set(COSEKEYS.kty, COSEKTY.EC2);
  map.set(COSEKEYS.alg, alg);
  map.set(COSEKEYS.crv, crv);
  map.set(COSEKEYS.x, isoBase64URL.toBuffer(jwk.x));
  map.set(COSEKEYS.y, isoBase64URL.toBuffer(jwk.y));
  return {
    privateKey: kp.privateKey,
    coseBytes: Uint8Array.from(isoCBOR.encode(map)),
    hash,
  };
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function runRegistrationAndAuthFlow(alg) {
  const rpID = 'try-webauthn.appspot.com';
  const origin = `https://${rpID}`;
  const credKey = await makeEC2Key(alg);
  const cmtgKey1 = await makeEC2Key(alg);
  const cmtgKey2 = await makeEC2Key(alg);

  const regOpts = await generateRegistrationOptions({
    rpName: 'WebAuthn Demo',
    rpID,
    userName: 'tester@example.com',
    userID: new Uint8Array([1, 2, 3, 4]),
    supportedAlgorithmIDs: [COSEALG.ES256, COSEALG.ES384],
    extensions: { credProps: true, cmtgKeys: true },
  });
  assert.equal(regOpts.extensions?.cmtgKeys, true);
  assert.equal(regOpts.extensions?.credProps, true);

  const rpIdHash = await sha256(new TextEncoder().encode(rpID));
  const flagsReg = new Uint8Array([0x01 | 0x04 | 0x08 | 0x10 | 0x40 | 0x80]);
  const counterReg = new Uint8Array([0, 0, 0, 0]);
  const aaguid = new Uint8Array(16).fill(0x12);
  const credId = new Uint8Array(32).fill(0x34);
  const credIdLen = new Uint8Array([0x00, credId.length]);

  const regExtMap = new Map();
  regExtMap.set('cmtgKeys', [cmtgKey1.coseBytes]);
  const regExtBytes = Uint8Array.from(isoCBOR.encode(regExtMap));

  const regAuthData = isoUint8Array.concat([
    rpIdHash,
    flagsReg,
    counterReg,
    aaguid,
    credIdLen,
    credId,
    credKey.coseBytes,
    regExtBytes,
  ]);
  const attObjMap = new Map();
  attObjMap.set('fmt', 'none');
  attObjMap.set('attStmt', new Map());
  attObjMap.set('authData', regAuthData);
  const attestationObject = Uint8Array.from(isoCBOR.encode(attObjMap));

  const regClientDataBytes = new TextEncoder().encode(
    JSON.stringify({
      type: 'webauthn.create',
      challenge: regOpts.challenge,
      origin,
    })
  );
  const regClientDataHash = await sha256(regClientDataBytes);
  const regCmtgSig = p1363ToDer(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: cmtgKey1.hash },
      cmtgKey1.privateKey,
      isoUint8Array.concat([regAuthData, regClientDataHash])
    )
  );

  const credIdB64 = isoBase64URL.fromBuffer(credId);
  const regVerification = await verifyRegistrationResponse({
    response: {
      id: credIdB64,
      rawId: credIdB64,
      type: 'public-key',
      response: {
        attestationObject: isoBase64URL.fromBuffer(attestationObject),
        clientDataJSON: isoBase64URL.fromBuffer(regClientDataBytes),
        transports: ['internal'],
      },
      // Include transitional Blink `cmtgKey` field to ensure it is ignored cleanly.
      clientExtensionResults: {
        credProps: { rk: true },
        cmtgKeys: [
          {
            signature: isoBase64URL.fromBuffer(regCmtgSig),
            cmtgKey: isoBase64URL.fromBuffer(cmtgKey1.coseBytes),
          },
        ],
      },
    },
    expectedChallenge: regOpts.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    supportedAlgorithmIDs: [COSEALG.ES256, COSEALG.ES384],
  });

  assert.equal(regVerification.verified, true);
  assert.equal(regVerification.registrationInfo?.cmtgKeys?.length, 1);
  assert.deepEqual(regVerification.registrationInfo.cmtgKeys[0], cmtgKey1.coseBytes);

  async function performAuth(activeCmtgKey, counterVal, options = {}) {
    const authOpts = await generateAuthenticationOptions({
      rpID,
      extensions: { cmtgKeys: true },
    });
    assert.equal(authOpts.extensions?.cmtgKeys, true);

    const flagsAuth = new Uint8Array([0x01 | 0x04 | 0x08 | 0x10 | 0x80]);
    const counterBuf = new Uint8Array([0, 0, 0, counterVal]);
    const extMap = new Map();
    extMap.set('cmtgKeys', [activeCmtgKey.coseBytes]);
    const extBytes = Uint8Array.from(isoCBOR.encode(extMap));
    const authData = isoUint8Array.concat([rpIdHash, flagsAuth, counterBuf, extBytes]);

    const clientDataBytes = new TextEncoder().encode(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: authOpts.challenge,
        origin,
      })
    );
    const clientDataHash = await sha256(clientDataBytes);
    const sigBase = isoUint8Array.concat([authData, clientDataHash]);
    const assertionSig = p1363ToDer(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: credKey.hash },
        credKey.privateKey,
        sigBase
      )
    );
    const cmtgSigBase = options.tamperSig
      ? isoUint8Array.concat([authData, new Uint8Array(32).fill(0xaa)])
      : sigBase;
    const cmtgSig = p1363ToDer(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: activeCmtgKey.hash },
        activeCmtgKey.privateKey,
        cmtgSigBase
      )
    );

    return verifyAuthenticationResponse({
      response: {
        id: credIdB64,
        rawId: credIdB64,
        type: 'public-key',
        response: {
          authenticatorData: isoBase64URL.fromBuffer(authData),
          clientDataJSON: isoBase64URL.fromBuffer(clientDataBytes),
          signature: isoBase64URL.fromBuffer(assertionSig),
        },
        clientExtensionResults: {
          cmtgKeys: [{ signature: isoBase64URL.fromBuffer(cmtgSig) }],
        },
      },
      expectedChallenge: authOpts.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credIdB64,
        publicKey: credKey.coseBytes,
        counter: counterVal - 1,
      },
    });
  }

  // Known trust group
  const authKnown = await performAuth(cmtgKey1, 2);
  assert.equal(authKnown.verified, true);
  assert.deepEqual(authKnown.authenticationInfo.cmtgKeys?.[0], cmtgKey1.coseBytes);

  // New trust group
  const authNew = await performAuth(cmtgKey2, 3);
  assert.equal(authNew.verified, true);
  assert.deepEqual(authNew.authenticationInfo.cmtgKeys?.[0], cmtgKey2.coseBytes);

  // Tampered CMTG signature rejected
  await assert.rejects(
    () => performAuth(cmtgKey1, 4, { tamperSig: true }),
    /CMTG key signature could not be verified/
  );

  // Algorithm mismatch rejected
  const mismatchedAlgKey = await makeEC2Key(
    alg === COSEALG.ES256 ? COSEALG.ES384 : COSEALG.ES256
  );
  await assert.rejects(
    () => performAuth(mismatchedAlgKey, 5),
    /did not match credential public key algorithm/
  );
}

test('sanitizeAuthenticationExtensions normalizes cmtgKeys and preserves other extensions', () => {
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: true }), {
    cmtgKeys: true,
  });
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: false }), {});
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: 'true' }), {});
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: 1 }), {});
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: null }), {});
  assert.deepEqual(sanitizeAuthenticationExtensions({ cmtgKeys: {} }), {});

  assert.deepEqual(
    sanitizeAuthenticationExtensions({
      cmtgKeys: true,
      crossDeviceFallbackUrl: '  https://example.com/fallback  ',
      txAuthSimple: '  Approve  ',
    }),
    {
      cmtgKeys: true,
      crossDeviceFallbackUrl: 'https://example.com/fallback',
      txAuthSimple: 'Approve',
    }
  );
});

test('cmtgKeys end-to-end registration and authentication verification (ES256)', async () => {
  await runRegistrationAndAuthFlow(COSEALG.ES256);
});

test('cmtgKeys end-to-end registration and authentication verification (ES384)', async () => {
  await runRegistrationAndAuthFlow(COSEALG.ES384);
});
