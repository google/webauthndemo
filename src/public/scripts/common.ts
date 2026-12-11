/**
 * Copyright 2022 Google LLC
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

import type {
  AuthenticationExtensionsClientInputsFuture,
  CredentialDeviceType,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  AuthenticatorTransport,
} from '@simplewebauthn/server';

export interface UserInfo {
  user_id: string
  name: string
  displayName: string
  picture: string
}

/**
 * Extended authentication extension inputs including draft/legacy extensions
 * not yet typed in `@simplewebauthn/server`:
 * - `txAuthSimple`: Simple Transaction Authorization extension
 * - `crossDeviceFallbackUrl`: Cross-Device Fallback URL extension
 *   (https://github.com/w3c/webauthn/pull/2380)
 */
export interface ExtendedAuthenticationExtensionsClientInputs
  extends AuthenticationExtensionsClientInputsFuture {
  txAuthSimple?: string;
  crossDeviceFallbackUrl?: string;
}

/**
 * Error codes for `WebAuthnOperationException` per W3C WebAuthn PR #2380.
 */
export type WebAuthnOperationErrorCode = 'cross-device-fallback';

/**
 * Custom DOMException raised when a WebAuthn ceremony ends due to an
 * operational condition (e.g., user consented to open the cross-device
 * fallback URL on a roaming hybrid authenticator).
 */
export interface WebAuthnOperationExceptionLike {
  readonly name: 'WebAuthnOperationException';
  readonly operationError: WebAuthnOperationErrorCode | string;
  readonly message: string;
  readonly code?: number;
}

export interface WebAuthnRegistrationObject extends
  Omit<PublicKeyCredentialCreationOptionsJSON, 'rp' | 'pubKeyCredParams' | 'challenge' | 'excludeCredentials'> {
  credentialsToExclude?: string[]
  customTimeout?: number
  abortTimeout?: number
}

export interface WebAuthnAuthenticationObject extends Omit<PublicKeyCredentialRequestOptionsJSON, 'challenge' | 'extensions'> {
  extensions?: ExtendedAuthenticationExtensionsClientInputs
  customTimeout?: number
  abortTimeout?: number
}

export type user_id = string;
export type credential_id = string;

export interface CMTGKeyRecordJSON {
  publicKey: string
  lastUsed: number
}

export interface StoredCredential {
  user_id: user_id
  // User visible identifier.
  credentialID: credential_id // roaming authenticator's credential id,
  credentialPublicKey: string // public key,
  counter: number // previous counter,
  aaguid?: string // AAGUID,
  registered?: number // registered epoc time,
  user_verifying: boolean // user verifying authenticator,
  authenticatorAttachment: "platform" | "cross-platform" | "undefined" // authenticator attachment,
  transports?: (AuthenticatorTransport | string)[] // list of transports,
  browser?: string
  os?: string
  platform?: string
  last_used?: number // last used epoc time,
  credentialDeviceType?: CredentialDeviceType,
  credentialBackedUp?: boolean,
  clientExtensionResults?: any,
  cmtgKeyRecords?: CMTGKeyRecordJSON[]
}

export interface AAGUID {
  name: string;
  icon_light?: string;
  icon_dark?: string;
}

export interface AAGUIDs {
  [key: string]: AAGUID
}
