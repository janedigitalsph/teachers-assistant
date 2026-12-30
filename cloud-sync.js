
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
