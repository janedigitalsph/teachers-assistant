
const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEF51yfQdHYKHYUOxE11ZrQhEV5cU2
vKHOczKiwZWgvvkX0FGtTvZwTTlKveLrxnPiYh7YVTCv95stVj/O5SWG9w==
-----END PUBLIC KEY-----`;

function base64UrlToBytes(value) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const binary = atob(
    base64 + "=".repeat((4 - base64.length % 4) % 4)
  );

  return Uint8Array.from(
    binary,
    c => c.charCodeAt(0)
  );
}

async function importLicensePublicKey() {
  const pem = LICENSE_PUBLIC_KEY
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s/g, "");

  const binary = Uint8Array.from(
    atob(pem),
    c => c.charCodeAt(0)
  );

  return crypto.subtle.importKey(
    "spki",
    binary,
    {
      name: "ECDSA",
      namedCurve: "P-256"
    },
    false,
    ["verify"]
  );
}

async function verifyOfflineLicense(token) {
  try {
    if (!token || typeof token !== "string") {
      return {
        valid: false,
        reason: "Missing license token"
      };
    }

    const parts = token.split(".");

    if (parts.length !== 2) {
      return {
        valid: false,
        reason: "Invalid token format"
      };
    }

    const [encodedPayload, signaturePart] = parts;

    // Decode payload for inspection.
    const payloadBytes = base64UrlToBytes(encodedPayload);

    const payload = JSON.parse(
      new TextDecoder().decode(payloadBytes)
    );

    // Import public key.
    const publicKey = await importLicensePublicKey();

    // IMPORTANT:
    // Verify the original encoded payload,
    // exactly as the Supabase function signed it.
    const message = new TextEncoder().encode(
      encodedPayload
    );

    const signatureBytes = base64UrlToBytes(
      signaturePart
    );

    const signatureValid = await crypto.subtle.verify(
      {
        name: "ECDSA",
        hash: "SHA-256"
      },
      publicKey,
      signatureBytes,
      message
    );

    if (!signatureValid) {
      return {
        valid: false,
        reason: "Invalid digital signature"
      };
    }

    // Check issuer and version.
    if (
      payload.issuer !== "TeachAssist" ||
      payload.version !== 1
    ) {
      return {
        valid: false,
        reason: "Invalid license issuer or version"
      };
    }

    // Check offline validity.
    if (
      payload.offline_until &&
      Date.now() > Date.parse(payload.offline_until)
    ) {
      return {
        valid: false,
        reason: "Offline license expired"
      };
    }

    // Check permanent license expiration, if applicable.
    if (
      payload.expires_at &&
      Date.now() > Date.parse(payload.expires_at)
    ) {
      return {
        valid: false,
        reason: "License expired"
      };
    }

    return {
      valid: true,
      payload,
      reason: "License verified successfully"
    };

  } catch (error) {
  console.error("License verification error:", error);

  return {
    valid: false,
    reason: "License verification failed: " +
      (error?.message || String(error))
  };
}
}
