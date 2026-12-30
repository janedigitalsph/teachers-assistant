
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

    
// Check license validity.
if (
  payload.valid !== true ||
  typeof payload.user_id !== "string" ||
  typeof payload.device_identifier !== "string"
) {
  return {
    valid: false,
    reason: "Invalid license details"
  };
}

// Check offline validity.
const offlineUntil = Date.parse(payload.offline_until);

if (
  !Number.isFinite(offlineUntil) ||
  Date.now() >= offlineUntil
) {
  return {
    valid: false,
    reason: "Offline license expired or invalid"
  };
}

// Check license expiration.
if (payload.expires_at !== null) {
  const expiresAt = Date.parse(payload.expires_at);

  if (
    !Number.isFinite(expiresAt) ||
    Date.now() >= expiresAt
  ) {
    return {
      valid: false,
      reason: "License expired or invalid"
    };
  }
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

function getTeachAssistDeviceIdentifier() {
  const storageKey = "teachassist.device.v1";
  let deviceIdentifier = localStorage.getItem(storageKey);

  if (deviceIdentifier === null) {
    deviceIdentifier = crypto.randomUUID();
    localStorage.setItem(storageKey, deviceIdentifier);
  }

  if (
    deviceIdentifier.length < 16 ||
    deviceIdentifier.length > 128
  ) {
    throw new Error("Invalid device identifier");
  }

  return deviceIdentifier;
}

async function activateTeachAssistLicense(client, activationKey) {
  const deviceIdentifier =
    getTeachAssistDeviceIdentifier();

  const key = activationKey.trim().toUpperCase();

  if (key.length !== 38) {
    throw new Error("Invalid activation key");
  }

  const { data: licenseId, error: activationError } =
    await client.rpc("activate_license", {
      p_activation_key: key
    });

  if (activationError) {
    throw new Error(activationError.message);
  }

  if (!licenseId) {
    throw new Error("License activation failed");
  }

  const { data: deviceId, error: deviceError } =
    await client.rpc("register_device", {
      p_license_id: licenseId,
      p_device_identifier: deviceIdentifier
    });

  if (deviceError) {
    throw new Error(deviceError.message);
  }

  return {
    success: true,
    licenseId,
    deviceId,
    deviceIdentifier
  };
}

async function retrieveTeachAssistOfflineLicense(client) {
  const deviceIdentifier =
    getTeachAssistDeviceIdentifier();

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession();

  if (sessionError || !sessionData.session) {
    throw new Error("Please sign in first");
  }

  const session = sessionData.session;

  const { data, error } =
    await client.functions.invoke(
      "issue-offline-license",
      {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        },
        body: {
          device_identifier: deviceIdentifier
        }
      }
    );

  
if (error) {
  let details = error.message;

  if (
    error.context &&
    typeof error.context.json === "function"
  ) {
    try {
      const response = await error.context.json();

      details =
        response.reason ||
        response.error ||
        response.message ||
        details;

    } catch {
      // Keep the original error message.
    }
  }

  throw new Error(details);
}


  if (!data || data.valid !== true || !data.token) {
    throw new Error("Unable to retrieve offline license");
  }

  const verification =
    await verifyOfflineLicense(data.token);

  if (!verification.valid) {
    throw new Error(verification.reason);
  }

  const payload = verification.payload;

  if (
    payload.app !== "TeachAssist" ||
    payload.user_id !== session.user.id ||
    payload.device_identifier !== deviceIdentifier
  ) {
    throw new Error("License identity mismatch");
  }

  localStorage.setItem(
    "teachassist.license.v1." + session.user.id,
    data.token
  );

  return verification;
}

async function validateTeachAssistLocalLicense(userId) {
  try {
    if (typeof userId !== "string" || !userId.trim()) {
      return {
        valid: false,
        reason: "Missing user identity"
      };
    }

    const deviceIdentifier =
      getTeachAssistDeviceIdentifier();

    const token = localStorage.getItem(
      "teachassist.license.v1." + userId
    );

    if (!token) {
      return {
        valid: false,
        reason: "No stored offline license"
      };
    }

    const verification =
      await verifyOfflineLicense(token);

    if (!verification.valid) {
      return verification;
    }

    const payload = verification.payload;

    if (
      payload.app !== "TeachAssist" ||
      payload.user_id !== userId ||
      payload.device_identifier !== deviceIdentifier
    ) {
      return {
        valid: false,
        reason: "License identity mismatch"
      };
    }

    return verification;

  } catch (error) {
    return {
      valid: false,
      reason: error.message || "Offline validation failed"
    };
  }
}

function showTeachAssistActivation(
  client,
  container,
  onSuccess
) {
  container.replaceChildren();

  const panel = document.createElement("div");
  panel.style.cssText =
    "max-width:420px;margin:40px auto;padding:24px;";

  const heading = document.createElement("h2");
  heading.textContent = "Activate TeachAssist";

  const description = document.createElement("p");
  description.textContent =
    "Enter your activation key to register this device.";

  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Enter activation key";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.maxLength = 38;
  input.style.cssText =
    "width:100%;box-sizing:border-box;margin:12px 0;";

  const button = document.createElement("button");
  button.textContent = "Activate License";
  button.style.width = "100%";

  const status = document.createElement("p");
  status.setAttribute("role", "status");

  button.onclick = async () => {
    button.disabled = true;
    input.disabled = true;
    status.textContent = "Activating license…";

    try {
      await activateTeachAssistLicense(
        client,
        input.value
      );

      status.textContent = "Verifying license…";

      await retrieveTeachAssistOfflineLicense(client);

      input.value = "";
      status.textContent = "Activation successful!";

      await onSuccess();

    } catch (error) {
      status.textContent =
        error.message || "Activation failed";

      button.disabled = false;
      input.disabled = false;
    }
  };

  panel.append(
    heading,
    description,
    input,
    button,
    status
  );

  container.append(panel);
}

function rememberTeachAssistAccount(userId) {
  if (typeof userId !== "string" || !userId.trim()) {
    throw new Error("Invalid account identity");
  }

  localStorage.setItem(
    "teachassist.lastAccount.v1",
    userId
  );
}

function getTeachAssistLastAccount() {
  return localStorage.getItem(
    "teachassist.lastAccount.v1"
  );
}

function clearTeachAssistLastAccount() {
  localStorage.removeItem(
    "teachassist.lastAccount.v1"
  );
}
function clearTeachAssistOfflineAccess(userId) {
  if (typeof userId === "string" && userId.trim()) {
    localStorage.removeItem(
      "teachassist.license.v1." + userId
    );
  }

  clearTeachAssistLastAccount();
}
