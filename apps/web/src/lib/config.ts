import { isAddress, type Address } from "viem";

export type Config = { chainId: number; rpcUrl: string; treasury: Address; token: Address; verifier?: Address };

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const chainId = Number(source.NEXT_PUBLIC_CHAIN_ID);
  const rpcUrl = source.NEXT_PUBLIC_RPC_URL ?? "";
  const treasury = source.NEXT_PUBLIC_TREASURY_ADDRESS ?? "";
  const token = source.NEXT_PUBLIC_TOKEN_ADDRESS ?? "";
  const verifier = source.NEXT_PUBLIC_VERIFIER_ADDRESS ?? "";
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error("NEXT_PUBLIC_CHAIN_ID không hợp lệ.");
  if (!/^https?:\/\//.test(rpcUrl)) throw new Error("NEXT_PUBLIC_RPC_URL phải là URL HTTP(S).");
  if (!isAddress(treasury) || /^0x0{40}$/i.test(treasury)) throw new Error("NEXT_PUBLIC_TREASURY_ADDRESS không hợp lệ.");
  if (!isAddress(token) || /^0x0{40}$/i.test(token)) throw new Error("NEXT_PUBLIC_TOKEN_ADDRESS không hợp lệ.");
  if (verifier && !isAddress(verifier)) throw new Error("NEXT_PUBLIC_VERIFIER_ADDRESS không hợp lệ.");
  return { chainId, rpcUrl, treasury: treasury as Address, token: token as Address,
    verifier: verifier && !/^0x0{40}$/i.test(verifier) ? verifier as Address : undefined };
}
