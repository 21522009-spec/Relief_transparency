import { BaseError, ContractFunctionRevertedError, decodeErrorResult, type Hex } from "viem";
import { treasuryAbi } from "./treasury-abi";
import { tokenAbi } from "./token-abi";

export const errorMessages: Record<string, string> = {
  ZeroAddress: "Địa chỉ không được để trống.", InvalidMetadataURI: "URI metadata không hợp lệ.",
  InvalidRoot: "Merkle root không hợp lệ.", InvalidAllocationId: "Allocation ID không hợp lệ.",
  InvalidReceiptCommitment: "Cần hash receipt khác 0.", InvalidAmount: "Số lượng không hợp lệ; proposal phải lớn hơn 0 và nhỏ hơn 2^64.",
  InvalidExpiry: "Hạn proposal phải trong tương lai và không quá 30 ngày.",
  UnknownCampaign: "Không tìm thấy campaign.", InactiveCampaign: "Campaign không hoạt động.",
  UnknownProposal: "Không tìm thấy proposal.", InvalidProposalState: "Proposal không còn ở trạng thái chờ.",
  ProposalExpired: "Proposal đã hết hạn.", NotApprover: "Ví này không thuộc nhóm approver.",
  AlreadyApproved: "Ví này đã duyệt proposal.", ApprovalNotFound: "Ví này chưa duyệt proposal.",
  QuorumNotReached: "Chưa đủ 3 phê duyệt.", PublicSignalMismatch: "Proof không khớp dữ liệu proposal.",
  PublicSignalOutOfField: "Public signal nằm ngoài Circom scalar field.",
  InvalidNullifier: "Nullifier không hợp lệ.", NullifierAlreadyUsed: "Nullifier đã được dùng.",
  InvalidProof: "Proof không hợp lệ.", UnsupportedToken: "Token này không được hỗ trợ.",
  UnsupportedTransferAmount: "Số token thực nhận không khớp số đã gửi.",
  InsufficientCampaignBalance: "Số dư được quy cho campaign không đủ.",
  InsufficientTokenBalance: "Số dư token thực tế của treasury không đủ.",
  AccessControlUnauthorizedAccount: "Ví không có quyền thực hiện thao tác này.",
  EnforcedPause: "Treasury đang tạm dừng.", ERC20InsufficientBalance: "Số dư ví không đủ.",
  ERC20InsufficientAllowance: "Ví chưa cấp đủ allowance.",
};

export function errorName(error: unknown): string | undefined {
  if (error instanceof BaseError) {
    const reverted = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) return reverted.data?.errorName;
  }
  let candidate: unknown = error;
  for (let depth = 0; depth < 10 && candidate && typeof candidate === "object"; depth++) {
    const item = candidate as { data?: Hex; cause?: unknown };
    if (typeof item.data === "string" && item.data.startsWith("0x")) {
      for (const abi of [treasuryAbi, tokenAbi]) {
        try { return decodeErrorResult({ abi, data: item.data }).errorName; } catch { /* try next ABI */ }
      }
    }
    candidate = item.cause;
  }
  return undefined;
}

export function friendlyError(error: unknown): string {
  const name = errorName(error);
  if (name && errorMessages[name]) return errorMessages[name];
  const message = error instanceof Error ? error.message : String(error);
  if (/user rejected|user denied/i.test(message)) return "Bạn đã từ chối giao dịch trong ví.";
  return "Giao dịch hoặc truy vấn thất bại. Kiểm tra mạng, địa chỉ và chi tiết kỹ thuật bên dưới.";
}
