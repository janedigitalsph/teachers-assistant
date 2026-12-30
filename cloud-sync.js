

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
}
