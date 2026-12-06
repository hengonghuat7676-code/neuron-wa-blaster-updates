import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { WhatsAppManager } from "../app/wa-manager.mjs";

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "neuron-qr-smoke-"));
let settled = false;
let failure = "";
const manager = new WhatsAppManager({
  dataDir,
  emit(channel, payload) {
    if (channel === "account:qr" && payload.dataUrl && !settled) {
      settled = true;
      console.log("QR_READY: received from WhatsApp using the verified live protocol version (QR content not printed)");
    }
    if (channel === "account:update" && payload.status === "disconnected") failure = payload.lastDisconnectReason || "Disconnected";
  }
});

try {
  await manager.initialize();
  await manager.add("QR Smoke Test");
  const deadline = Date.now() + 45_000;
  while (!settled && !failure && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 250));
  if (!settled) throw new Error(failure || "QR was not generated within 45 seconds");
} finally {
  manager.shutdown();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await fs.rm(dataDir, { recursive: true, force: true });
}
