

"use strict";

// TeachAssist Cloud Synchronization
// Stage 1: Secure cloud communication



async function fetchTeachAssistCloudWorkspace(client) {
  if (!navigator.onLine) {
    throw new Error("Internet connection required.");
  }

  const deviceIdentifier =
    getTeachAssistDeviceIdentifier();

  const { data, error } = await client.rpc(
    "get_teacher_workspace",
    {
      p_device_identifier: deviceIdentifier
    }
  );

  if (error) throw new Error(error.message);

  if (!data || data.success !== true) {
    throw new Error(
      data?.details ||
      data?.reason ||
      "Cloud retrieval failed."
    );
  }

  if (data.exists === true) {
    if (
      !validateTeachAssistEncryptedWorkspace(
        data.encrypted_data
      )
    ) {
      throw new Error("Invalid cloud workspace format.");
    }
  } else if (data.exists !== false) {
    throw new Error("Invalid cloud response.");
  }

  return data;
}

async function uploadTeachAssistCloudWorkspace(
  client,
  encryptedData,
  expectedVersion
) {
  if (!navigator.onLine) {
    throw new Error("Internet connection required.");
  }

  if (!validateTeachAssistEncryptedWorkspace(encryptedData)) {
    throw new Error("Invalid encrypted workspace format.");
  }

  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0
  ) {
    throw new Error("Invalid workspace version.");
  }

  const deviceIdentifier =
    getTeachAssistDeviceIdentifier();

  const { data, error } = await client.rpc(
    "sync_teacher_workspace",
    {
      p_encrypted_data: encryptedData,
      p_expected_version: expectedVersion,
      p_device_identifier: deviceIdentifier
    }
  );

  if (error) throw new Error(error.message);

  if (data?.reason === "version_conflict") {
    return {
      success: false,
      conflict: true,
      reason: "version_conflict"
    };
  }

  if (!data || data.success !== true) {
    throw new Error(
      data?.details ||
      data?.reason ||
      "Cloud upload failed."
    );
  }

  return data;
}

function validateTeachAssistEncryptedWorkspace(raw) {
  try {
    if (typeof raw !== "string" || !raw.trim()) {
      return false;
    }

    const workspace = JSON.parse(raw);

    if (!workspace || workspace.version !== 1) {
      return false;
    }

    const allowedFields = [
      "version", "salt", "iv", "cipher"
    ];

    if (
      Object.keys(workspace).length !== 4 ||
      Object.keys(workspace).some(
        key => !allowedFields.includes(key)
      )
    ) {
      return false;
    }

    if (
      typeof workspace.salt !== "string" ||
      typeof workspace.iv !== "string" ||
      typeof workspace.cipher !== "string"
    ) {
      return false;
    }

    if (atob(workspace.salt).length !== 16) {
      return false;
    }

    if (atob(workspace.iv).length !== 12) {
      return false;
    }

    if (atob(workspace.cipher).length <= 16) {
      return false;
    }

    return true;

  } catch (error) {
    return false;
  }
}

function getTeachAssistSyncStorageKey(userId) {
  if (
    typeof userId !== "string" ||
    !userId.trim()
  ) {
    throw new Error("Invalid account identity.");
  }

  return "teachassist.sync.v1." + userId;
}

function getTeachAssistSyncState(userId) {
  const raw = localStorage.getItem(
    getTeachAssistSyncStorageKey(userId)
  );

  if (raw === null) {
    return null;
  }

  const state = JSON.parse(raw);

  if (
    !state ||
    !Number.isSafeInteger(state.version) ||
    state.version < 1 ||
    typeof state.snapshotHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(state.snapshotHash) ||
    !Number.isFinite(Date.parse(state.lastSync))
  ) {
    throw new Error("Invalid synchronization state.");
  }

  return state;
}

async function hashTeachAssistSnapshot(snapshot) {
  if (typeof snapshot !== "string") {
    throw new Error("Invalid workspace snapshot.");
  }

  const bytes = new TextEncoder().encode(snapshot);

  const hash = await crypto.subtle.digest(
    "SHA-256",
    bytes
  );

  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}


async function saveTeachAssistSyncState(
  userId,
  version,
  encryptedSnapshot,
  workspaceSnapshot
) {
  if (
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    throw new Error("Invalid cloud version.");
  }

  if (
    !validateTeachAssistEncryptedWorkspace(
      encryptedSnapshot
    )
  ) {
    throw new Error("Invalid encrypted workspace.");
  }

  if (
    typeof workspaceSnapshot !== "string" ||
    !workspaceSnapshot.trim()
  ) {
    throw new Error("Invalid local workspace snapshot.");
  }

  const snapshotHash =
    await hashTeachAssistSnapshot(workspaceSnapshot);

  const state = {
    version,
    snapshotHash,
    lastSync: new Date().toISOString()
  };

  localStorage.setItem(
    getTeachAssistSyncStorageKey(userId),
    JSON.stringify(state)
  );

  return state;
}

async function hasTeachAssistLocalChanges(
  userId,
  workspaceSnapshot
) {
  if (
    typeof workspaceSnapshot !== "string" ||
    !workspaceSnapshot.trim()
  ) {
    throw new Error("Invalid local workspace.");
  }

  const syncState = getTeachAssistSyncState(userId);

  // No previous successful synchronization.
  if (!syncState) {
    return true;
  }

  const currentHash =
    await hashTeachAssistSnapshot(workspaceSnapshot);

  return currentHash !== syncState.snapshotHash;
}

async function prepareTeachAssistCloudSnapshot(
  workspaceValue,
  encryptionKey,
  encryptionSalt
) {
  if (
    !workspaceValue ||
    typeof workspaceValue !== "object" ||
    !encryptionKey ||
    !(encryptionSalt instanceof Uint8Array) ||
    encryptionSalt.length !== 16
  ) {
    throw new Error("Invalid workspace encryption inputs.");
  }

  const workspaceSnapshot =
    JSON.stringify(workspaceValue);

  const encryptedObject = await seal(
    workspaceValue,
    encryptionKey,
    encryptionSalt
  );

  const encryptedSnapshot =
    JSON.stringify(encryptedObject);

  if (
    !validateTeachAssistEncryptedWorkspace(
      encryptedSnapshot
    )
  ) {
    throw new Error("Encrypted snapshot validation failed.");
  }

  return {
    workspaceSnapshot,
    encryptedSnapshot
  };
}

async function decryptTeachAssistCloudSnapshot(
  encryptedData,
  sourcePassword
) {
  if (
    !validateTeachAssistEncryptedWorkspace(
      encryptedData
    )
  ) {
    throw new Error("Invalid cloud workspace format.");
  }

  if (
    typeof sourcePassword !== "string" ||
    sourcePassword.length === 0
  ) {
    throw new Error("Workspace password is required.");
  }

  const encryptedObject = JSON.parse(encryptedData);

  const result = await openVault(
    encryptedObject,
    sourcePassword
  );

  return {
    workspaceValue: result.value,
    verified: true
  };
}

async function prepareTeachAssistLocalRestore(
  workspaceValue,
  localKey,
  localSalt
) {
  if (
    !workspaceValue ||
    typeof workspaceValue !== "object" ||
    !workspaceValue.profile ||
    typeof workspaceValue.year !== "string" ||
    !["1", "2", "3"].includes(workspaceValue.term) ||
    !Array.isArray(workspaceValue.learners)
  ) {
    throw new Error("Invalid downloaded workspace data.");
  }

  if (
    !localKey ||
    !(localSalt instanceof Uint8Array) ||
    localSalt.length !== 16
  ) {
    throw new Error("Invalid local encryption settings.");
  }

  const encryptedObject = await seal(
    workspaceValue,
    localKey,
    localSalt
  );

  const encryptedSnapshot =
    JSON.stringify(encryptedObject);

  if (
    !validateTeachAssistEncryptedWorkspace(
      encryptedSnapshot
    )
  ) {
    throw new Error("Local encryption verification failed.");
  }

  return encryptedSnapshot;
}

async function checkTeachAssistCloudStatus(client, userId) {
  const cloud = await fetchTeachAssistCloudWorkspace(client);

  const localSync = getTeachAssistSyncState(userId);

  if (!cloud.exists) {
    return {
      status: "cloud_empty",
      cloudVersion: 0,
      localVersion: localSync?.version ?? 0
    };
  }

  if (!localSync) {
    return {
      status: "not_synchronized",
      cloudVersion: cloud.version,
      localVersion: 0
    };
  }

  if (cloud.version > localSync.version) {
    return {
      status: "cloud_newer",
      cloudVersion: cloud.version,
      localVersion: localSync.version
    };
  }

  if (cloud.version < localSync.version) {
    return {
      status: "version_mismatch",
      cloudVersion: cloud.version,
      localVersion: localSync.version
    };
  }

  return {
    status: "version_matched",
    cloudVersion: cloud.version,
    localVersion: localSync.version
  };
}/* Independent Cloud Sync Encryption */

function validateTeachAssistSyncPassphrase(passphrase) {
  return typeof passphrase === "string" &&
    passphrase.length >= 16 &&
    passphrase.length <= 256 &&
    passphrase.trim().length >= 16;
}

async function deriveTeachAssistSyncKey(passphrase, salt) {
  if (!validateTeachAssistSyncPassphrase(passphrase)) {
    throw new Error(
      "Sync passphrase must contain 16–256 characters."
    );
  }

  if (!(salt instanceof Uint8Array) ||
      salt.length !== 16) {
    throw new Error("Invalid encryption salt.");
  }

  const encoder = new TextEncoder();

  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt,
      iterations: 600000,
      hash: "SHA-256"
    },
    baseKey,
    {
      name: "AES-GCM",
      length: 256
    },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptTeachAssistSyncWorkspace(
  workspace,
  passphrase
) {
  if (!workspace ||
      typeof workspace !== "object" ||
      !workspace.profile ||
      typeof workspace.year !== "string" ||
      !["1", "2", "3"].includes(String(workspace.term)) ||
      !Array.isArray(workspace.learners)) {
    throw new Error("Invalid workspace.");
  }

  const salt = crypto.getRandomValues(
    new Uint8Array(16)
  );

  const iv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const key = await deriveTeachAssistSyncKey(
    passphrase,
    salt
  );

  const snapshot = JSON.stringify(workspace);

  const encrypted = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv
    },
    key,
    new TextEncoder().encode(snapshot)
  );

  function encodeBase64(bytes) {
    let binary = "";

    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }

    return btoa(binary);
  }

  const encryptedSnapshot = JSON.stringify({
    version: 1,
    salt: encodeBase64(salt),
    iv: encodeBase64(iv),
    cipher: encodeBase64(
      new Uint8Array(encrypted)
    )
  });

  if (!validateTeachAssistEncryptedWorkspace(
    encryptedSnapshot
  )) {
    throw new Error("Invalid encrypted snapshot.");
  }

  return {
    workspaceSnapshot: snapshot,
    encryptedSnapshot: encryptedSnapshot
  };
}

async function decryptTeachAssistSyncWorkspace(
  encryptedSnapshot,
  passphrase
) {
  if (!validateTeachAssistEncryptedWorkspace(
    encryptedSnapshot
  )) {
    throw new Error("Invalid encrypted workspace.");
  }

  const encrypted = JSON.parse(encryptedSnapshot);

  function decodeBase64(value) {
    return Uint8Array.from(
      atob(value),
      character => character.charCodeAt(0)
    );
  }

  const salt = decodeBase64(encrypted.salt);
  const iv = decodeBase64(encrypted.iv);
  const cipher = decodeBase64(encrypted.cipher);

  const key = await deriveTeachAssistSyncKey(
    passphrase,
    salt
  );

  let decrypted;

  try {
    decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: iv
      },
      key,
      cipher
    );
  } catch {
    throw new Error(
      "Incorrect sync passphrase or damaged cloud data."
    );
  }

  const workspace = JSON.parse(
    new TextDecoder().decode(decrypted)
  );

  if (!workspace ||
      !workspace.profile ||
      typeof workspace.year !== "string" ||
      !["1", "2", "3"].includes(String(workspace.term)) ||
      !Array.isArray(workspace.learners)) {
    throw new Error("Invalid decrypted workspace.");
  }

  return workspace;
}
async function initializeTeachAssistCloudWorkspace(
  client,
  userId,
  workspace,
  passphrase
) {
  if (!navigator.onLine) {
    throw new Error("Internet connection required.");
  }

  if (!validateTeachAssistSyncPassphrase(passphrase)) {
    throw new Error(
      "Sync passphrase must contain 16–256 characters."
    );
  }

  const { data: authData, error: authError } =
    await client.auth.getUser();

  if (authError) {
    throw new Error(authError.message);
  }

  if (!authData?.user ||
      authData.user.id !== userId) {
    throw new Error("Invalid account session.");
  }

  const existing =
    await fetchTeachAssistCloudWorkspace(client);

  if (existing.exists !== false ||
      existing.version !== 0) {
    throw new Error(
      "Cloud workspace already exists. Upload cancelled."
    );
  }

  const prepared =
    await encryptTeachAssistSyncWorkspace(
      workspace,
      passphrase
    );

  const verification =
    await decryptTeachAssistSyncWorkspace(
      prepared.encryptedSnapshot,
      passphrase
    );

  if (
    JSON.stringify(verification) !==
    prepared.workspaceSnapshot
  ) {
    throw new Error(
      "Encryption verification failed."
    );
  }

  const result =
    await uploadTeachAssistCloudWorkspace(
      client,
      prepared.encryptedSnapshot,
      0
    );

  if (result.conflict) {
    throw new Error(
      "Cloud version conflict. Upload cancelled."
    );
  }

  if (result.success !== true) {
    throw new Error("Cloud upload failed.");
  }

  const confirmed =
    await fetchTeachAssistCloudWorkspace(client);

  if (
    confirmed.exists !== true ||
    confirmed.version !== 1 ||
    confirmed.encrypted_data !==
      prepared.encryptedSnapshot
  ) {
    throw new Error(
      "Upload may have succeeded, but verification failed. Do not retry blindly."
    );
  }

  let metadataSaved = false;

  try {
    await saveTeachAssistSyncState(
      userId,
      confirmed.version,
      prepared.encryptedSnapshot,
      prepared.workspaceSnapshot
    );

    metadataSaved = true;

  } catch {
    metadataSaved = false;
  }

  return {
    success: true,
    verified: true,
    version: confirmed.version,
    metadataSaved: metadataSaved
  };
}
async function downloadTeachAssistCloudWorkspace(
  client,
  userId,
  passphrase
) {
  if (!navigator.onLine) {
    throw new Error("Internet connection required.");
  }

  if (!validateTeachAssistSyncPassphrase(passphrase)) {
    throw new Error("Invalid sync passphrase.");
  }

  const { data: authData, error: authError } =
    await client.auth.getUser();

  if (authError) {
    throw new Error(authError.message);
  }

  if (
    !authData?.user ||
    authData.user.id !== userId
  ) {
    throw new Error("Invalid account session.");
  }

  const cloud =
    await fetchTeachAssistCloudWorkspace(client);

  if (cloud.exists !== true) {
    throw new Error("No cloud workspace found.");
  }

  if (
    !Number.isSafeInteger(cloud.version) ||
    cloud.version < 1
  ) {
    throw new Error("Invalid cloud workspace version.");
  }

  if (!validateTeachAssistEncryptedWorkspace(
    cloud.encrypted_data
  )) {
    throw new Error("Invalid encrypted cloud data.");
  }

  const workspace =
    await decryptTeachAssistSyncWorkspace(
      cloud.encrypted_data,
      passphrase
    );

  const workspaceSnapshot =
    JSON.stringify(workspace);

  const snapshotHash =
    await hashTeachAssistSnapshot(
      workspaceSnapshot
    );

  const { data: confirmedAuth, error: confirmError } =
    await client.auth.getUser();

  if (
    confirmError ||
    confirmedAuth?.user?.id !== userId
  ) {
    throw new Error("Account session changed.");
  }

  return {
    success: true,
    verified: true,
    userId: userId,
    version: cloud.version,
    workspace: workspace,
    workspaceSnapshot: workspaceSnapshot,
    encryptedSnapshot: cloud.encrypted_data,
    snapshotHash: snapshotHash
  };
}async function prepareTeachAssistVerifiedRestore(
  downloaded,
  localKey,
  localSalt
) {
  if (
    !downloaded ||
    downloaded.success !== true ||
    downloaded.verified !== true
  ) {
    throw new Error(
      "Cloud workspace has not been verified."
    );
  }

  if (!localKey) {
    throw new Error("Local vault key unavailable.");
  }

  if (
    !(localSalt instanceof Uint8Array) ||
    localSalt.length !== 16
  ) {
    throw new Error("Invalid local vault salt.");
  }

  const workspace = downloaded.workspace;

  if (
    !workspace ||
    !workspace.profile ||
    typeof workspace.year !== "string" ||
    !["1", "2", "3"].includes(
      String(workspace.term)
    ) ||
    !Array.isArray(workspace.learners)
  ) {
    throw new Error("Invalid workspace structure.");
  }

  const originalSnapshot =
    JSON.stringify(workspace);

  const originalHash =
    await hashTeachAssistSnapshot(
      originalSnapshot
    );

  if (
    originalHash !== downloaded.snapshotHash ||
    originalSnapshot !== downloaded.workspaceSnapshot
  ) {
    throw new Error(
      "Downloaded workspace integrity mismatch."
    );
  }

  const localEncrypted = await seal(
    JSON.parse(originalSnapshot),
    localKey,
    localSalt
  );

  const encryptedSnapshot =
    JSON.stringify(localEncrypted);

  if (!validateTeachAssistEncryptedWorkspace(
    encryptedSnapshot
  )) {
    throw new Error("Invalid local encrypted format.");
  }

  function decodeBase64(value) {
    return Uint8Array.from(
      atob(value),
      character => character.charCodeAt(0)
    );
  }

  const restoredSalt =
    decodeBase64(localEncrypted.salt);

  if (
    restoredSalt.length !== localSalt.length ||
    !restoredSalt.every(
      (byte, index) => byte === localSalt[index]
    )
  ) {
    throw new Error("Local vault salt mismatch.");
  }

  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decodeBase64(localEncrypted.iv)
    },
    localKey,
    decodeBase64(localEncrypted.cipher)
  );

  const restoredWorkspace = JSON.parse(
    new TextDecoder().decode(decrypted)
  );

  const restoredSnapshot =
    JSON.stringify(restoredWorkspace);

  const restoredHash =
    await hashTeachAssistSnapshot(
      restoredSnapshot
    );

  if (
    restoredHash !== originalHash ||
    restoredSnapshot !== originalSnapshot
  ) {
    throw new Error(
      "Local restoration integrity check failed."
    );
  }

  return {
    success: true,
    verified: true,
    userId: downloaded.userId,
    version: downloaded.version,
    workspace: restoredWorkspace,
    workspaceSnapshot: restoredSnapshot,
    encryptedSnapshot: encryptedSnapshot,
    snapshotHash: restoredHash
  };
}
async function createTeachAssistRestoreBackup(
  userId,
  localVaultName,
  localKey,
  currentWorkspace
) {
  if (
    typeof userId !== "string" ||
    !userId ||
    typeof localVaultName !== "string" ||
    !localVaultName ||
    !localKey ||
    !currentWorkspace
  ) {
    throw new Error("Invalid local vault information.");
  }

  const currentSnapshot =
    JSON.stringify(currentWorkspace);

  const originalEncrypted =
    localStorage.getItem(localVaultName);

  if (!originalEncrypted) {
    throw new Error("Existing local vault not found.");
  }

  if (!validateTeachAssistEncryptedWorkspace(
    originalEncrypted
  )) {
    throw new Error("Invalid existing local vault.");
  }

  const original = JSON.parse(originalEncrypted);

  function decodeBase64(value) {
    return Uint8Array.from(
      atob(value),
      character => character.charCodeAt(0)
    );
  }

  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decodeBase64(original.iv)
    },
    localKey,
    decodeBase64(original.cipher)
  );

  const savedWorkspace = JSON.parse(
    new TextDecoder().decode(decrypted)
  );

  if (
    JSON.stringify(savedWorkspace) !==
    currentSnapshot
  ) {
    throw new Error(
      "Local records are not fully saved. Backup cancelled."
    );
  }

  const backupKey =
    "teachassist_restore_backup_" +
    userId + "_" +
    crypto.randomUUID();

  if (
    localStorage.getItem(localVaultName) !==
    originalEncrypted
  ) {
    throw new Error(
      "Local vault changed. Backup cancelled."
    );
  }

  try {
    localStorage.setItem(
      backupKey,
      originalEncrypted
    );

    if (
      localStorage.getItem(backupKey) !==
      originalEncrypted
    ) {
      throw new Error(
        "Backup verification failed."
      );
    }
  } catch (error) {
    localStorage.removeItem(backupKey);

    throw new Error(
      "Unable to create verified backup: " +
      error.message
    );
  }

  return {
    success: true,
    verified: true,
    userId: userId,
    backupKey: backupKey,
    vaultName: localVaultName,
    originalEncrypted: originalEncrypted,
    workspaceSnapshot: currentSnapshot,
    createdAt: new Date().toISOString()
  };
}
function commitTeachAssistLocalRestore(
  prepared,
  backup,
  currentUserId,
  currentVaultName,
  currentWorkspace
) {
  if (
    !prepared ||
    prepared.success !== true ||
    prepared.verified !== true
  ) {
    throw new Error("Restoration is not verified.");
  }

  if (
    !backup ||
    backup.success !== true ||
    backup.verified !== true
  ) {
    throw new Error("Verified backup is required.");
  }

  if (
    !currentUserId ||
    prepared.userId !== currentUserId ||
    backup.userId !== currentUserId
  ) {
    throw new Error("Account mismatch.");
  }

  if (
    !currentVaultName ||
    backup.vaultName !== currentVaultName
  ) {
    throw new Error("Local vault mismatch.");
  }

  if (
    JSON.stringify(currentWorkspace) !==
    backup.workspaceSnapshot
  ) {
    throw new Error(
      "Current workspace has changed."
    );
  }

  if (!validateTeachAssistEncryptedWorkspace(
    prepared.encryptedSnapshot
  )) {
    throw new Error(
      "Invalid restoration data."
    );
  }

  const existingBackup =
    localStorage.getItem(backup.backupKey);

  if (
    !existingBackup ||
    existingBackup !== backup.originalEncrypted
  ) {
    throw new Error(
      "Backup is missing or damaged."
    );
  }

  const currentEncrypted =
    localStorage.getItem(currentVaultName);

  if (
    currentEncrypted !== backup.originalEncrypted
  ) {
    throw new Error(
      "Local vault changed. Restoration cancelled."
    );
  }

  if (
    prepared.workspaceSnapshot ===
    backup.workspaceSnapshot
  ) {
    return {
      success: true,
      replaced: false,
      identical: true,
      version: prepared.version
    };
  }

  let written = false;

  try {
    localStorage.setItem(
      currentVaultName,
      prepared.encryptedSnapshot
    );

    written = true;

    const confirmed =
      localStorage.getItem(currentVaultName);

    if (
      confirmed !== prepared.encryptedSnapshot
    ) {
      throw new Error(
        "Restoration verification failed."
      );
    }

    return {
      success: true,
      replaced: true,
      identical: false,
      version: prepared.version,
      backupKey: backup.backupKey,
      reloadRequired: true
    };

  } catch (error) {
    if (written) {
      try {
        localStorage.setItem(
          currentVaultName,
          existingBackup
        );

        if (
          localStorage.getItem(currentVaultName) !==
          existingBackup
        ) {
          throw new Error(
            "Rollback verification failed."
          );
        }
      } catch {
        throw new Error(
          "Automatic rollback failed. " +
          "Keep your encrypted backup and " +
          "do not continue editing."
        );
      }
    }

    throw new Error(
      "Restoration failed: " + error.message
    );
  }
}
async function updateTeachAssistCloudWorkspace(
  client,
  userId,
  workspace,
  passphrase
) {
  if (!navigator.onLine) {
    throw new Error("Internet connection required.");
  }

  if (!validateTeachAssistSyncPassphrase(passphrase)) {
    throw new Error("Invalid sync passphrase.");
  }

  const { data: authData, error: authError } =
    await client.auth.getUser();

  if (
    authError ||
    authData?.user?.id !== userId
  ) {
    throw new Error("Invalid account session.");
  }

  const localState =
    getTeachAssistSyncState(userId);

  if (
    !localState ||
    !Number.isSafeInteger(localState.version) ||
    localState.version < 1
  ) {
    throw new Error(
      "Verify or restore the cloud workspace first."
    );
  }

  const cloud =
    await fetchTeachAssistCloudWorkspace(client);

  if (cloud.exists !== true) {
    throw new Error("Cloud workspace not found.");
  }

  if (cloud.version !== localState.version) {
    return {
      success: false,
      conflict: true,
      reason: "version_conflict",
      localVersion: localState.version,
      cloudVersion: cloud.version
    };
  }

  const cloudWorkspace =
    await decryptTeachAssistSyncWorkspace(
      cloud.encrypted_data,
      passphrase
    );

  const cloudHash =
    await hashTeachAssistSnapshot(
      JSON.stringify(cloudWorkspace)
    );

  if (cloudHash !== localState.snapshotHash) {
    throw new Error(
      "Cloud baseline mismatch. Upload cancelled."
    );
  }

  const currentSnapshot =
    JSON.stringify(workspace);

  const currentHash =
    await hashTeachAssistSnapshot(
      currentSnapshot
    );

  if (currentHash === cloudHash) {
    return {
      success: true,
      unchanged: true,
      version: cloud.version
    };
  }

  const prepared =
    await encryptTeachAssistSyncWorkspace(
      JSON.parse(currentSnapshot),
      passphrase
    );

  const verified =
    await decryptTeachAssistSyncWorkspace(
      prepared.encryptedSnapshot,
      passphrase
    );

  if (
    JSON.stringify(verified) !== currentSnapshot
  ) {
    throw new Error(
      "Encryption verification failed."
    );
  }

  const { data: confirmedAuth, error: confirmError } =
    await client.auth.getUser();

  if (
    confirmError ||
    confirmedAuth?.user?.id !== userId
  ) {
    throw new Error("Account session changed.");
  }

  const uploaded =
    await uploadTeachAssistCloudWorkspace(
      client,
      prepared.encryptedSnapshot,
      cloud.version
    );

  if (uploaded.conflict) {
    return {
      success: false,
      conflict: true,
      reason: "version_conflict"
    };
  }

  const confirmed =
    await fetchTeachAssistCloudWorkspace(client);

  if (
    confirmed.exists !== true ||
    confirmed.version !== cloud.version + 1 ||
    confirmed.encrypted_data !==
      prepared.encryptedSnapshot
  ) {
    throw new Error(
      "Upload may have succeeded, but verification " +
      "failed. Check cloud status before retrying."
    );
  }

  let metadataSaved = false;

  try {
    await saveTeachAssistSyncState(
      userId,
      confirmed.version,
      prepared.encryptedSnapshot,
      currentSnapshot
    );

    metadataSaved = true;

  } catch {
    metadataSaved = false;
  }

  return {
    success: true,
    verified: true,
    unchanged: false,
    version: confirmed.version,
    metadataSaved: metadataSaved
  };
}


