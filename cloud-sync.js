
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

  if (
    typeof encryptedData !== "string" ||
    !encryptedData.trim()
  ) {
    throw new Error("Invalid encrypted workspace.");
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

  return data;
}
