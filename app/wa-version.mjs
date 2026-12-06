import { fetchLatestWaWebVersion } from "@whiskeysockets/baileys";

// Never silently advertise the stale Baileys bundled/repository version.
export async function resolveWhatsAppWebVersion(fetchVersion = fetchLatestWaWebVersion) {
  let result;
  try { result = await fetchVersion({ signal: AbortSignal.timeout(15_000) }); }
  catch (error) { throw new Error(`Unable to verify the current WhatsApp Web version. Check your connection and retry. ${error?.message || "Version lookup failed"}`); }
  const version = result?.version;
  if (result?.isLatest !== true || !Array.isArray(version) || version.length !== 3 || !version.every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error(`Unable to verify the current WhatsApp Web version. No outdated fallback was used. Check your connection and retry. ${result?.error?.message || "Invalid or unverified version response"}`);
  }
  return version;
}
