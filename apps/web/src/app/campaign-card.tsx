import React from "react";
import { formatAmount, type Campaign } from "@/lib/dashboard";

export function CampaignCard({ campaign, decimals, symbol }: { campaign: Campaign; decimals: number; symbol: string }) {
  return <article className="card"><h3>Campaign #{campaign.id.toString()} <span className="badge">{campaign.active ? "Hoạt động" : "Không hoạt động"}</span></h3>
    <p>Metadata URI: <code>{campaign.metadataURI}</code></p><p>Ngày tạo: {new Date(Number(campaign.createdAt) * 1000).toLocaleString("vi-VN")}</p>
    <div className="metrics"><div><span>Quyên góp được quy</span><strong>{formatAmount(campaign.totalReceived, decimals)} {symbol}</strong></div>
      <div><span>Đã giải ngân</span><strong>{formatAmount(campaign.totalDisbursed, decimals)} {symbol}</strong></div>
      <div><span>Số dư được quy</span><strong>{formatAmount(campaign.remaining, decimals)} {symbol}</strong></div></div>
    {campaign.eventDonationTotal !== campaign.totalReceived && <p className="error">Donation events không khớp tổng trên contract.</p>}</article>;
}
