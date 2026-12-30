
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

  if (error) {
    throw new Error(error.message);
  }

  if (!data || data.success !== true) {
    throw new Error(
      data?.details ||
      data?.reason ||
      "Cloud retrieval failed."
    );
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

  if (error) {
    throw new Error(error.message);
  }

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

  
if (
  data.exists === true &&
  !validateTeachAssistEncryptedWorkspace(
    data.encrypted_data
  )
) {
  throw new Error(
    "Invalid cloud workspace format."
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
