export const vnd = (amount: string) => new Intl.NumberFormat('vi-VN').format(BigInt(amount)) + ' ₫';
export const vnTime = (value: string | null) => value
  ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) + ' (giờ Việt Nam)'
  : 'Chưa có';
