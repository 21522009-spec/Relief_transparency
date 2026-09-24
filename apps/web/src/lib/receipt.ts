import type { Hex } from "viem";

export type ReceiptMode = "public-redacted" | "private-encrypted";

export async function hashFile(file: File): Promise<Hex> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return `0x${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function matchingHash(actual: Hex, commitment: Hex): boolean {
  return actual.toLowerCase() === commitment.toLowerCase();
}
