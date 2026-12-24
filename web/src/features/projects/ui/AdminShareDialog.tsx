import { useRotateAdminShareLink } from "@features/projects/api/members-api";
import { copyText } from "@shared/lib/clipboard";
import { DialogShell } from "@shared/ui/DialogShell";
import { Copy, ExternalLink, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";

export interface AdminShareDialogProps {
	open: boolean;
	onClose: () => void;
	sharePath: string;
	adminName?: string;
}

/**
 * 管理员专属扫码分享弹窗（每位管理员唯一二维码与分享链接）：
 * - 普通用户扫码或打开链接即可选择姓名填报任务进度；
 * - 若通过「新建账户」进入填报系统，用户信息将自动同步至当前管理员的用户列表与人员列表。
 */
export function AdminShareDialog({ open, onClose, sharePath, adminName }: AdminShareDialogProps) {
	const rotateLink = useRotateAdminShareLink();
	const shareUrl = sharePath ? `${window.location.origin}${sharePath}` : "";

	const handleCopy = () => {
		if (!shareUrl) return;
		copyText(shareUrl, "专属填报链接");
	};

	const handleRotate = async () => {
		try {
			await rotateLink.mutateAsync();
			toast.success("已生成新分享链接，旧二维码立即失效");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "重置链接失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title={adminName ? `${adminName} · 专属填报二维码` : "管理员专属填报二维码"}
			description="普通用户微信扫码或点击链接即可选择姓名填报任务进度；通过「新建账户」加入后将自动同步到您的用户列表。"
			size="sm"
		>
			<div className="space-y-4 px-1 pb-2 text-center">
				{shareUrl ? (
					<>
						<div className="inline-flex rounded-2xl border border-line bg-white p-4 shadow-xs">
							<QRCodeSVG value={shareUrl} size={184} fgColor="#0f172a" />
						</div>
						<div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-left text-[11px] text-muted">
							<span className="min-w-0 flex-1 truncate font-mono text-foreground">
								{shareUrl}
							</span>
							<button
								type="button"
								onClick={() => void handleCopy()}
								className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-deep"
							>
								<Copy className="size-3" />
								<span>复制</span>
							</button>
						</div>
						<div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
							<button
								type="button"
								disabled={rotateLink.isPending}
								onClick={() => void handleRotate()}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 font-medium text-muted transition hover:bg-paper hover:text-foreground disabled:opacity-50"
							>
								<RefreshCw
									className={`size-3.5 ${rotateLink.isPending ? "animate-spin" : ""}`}
								/>
								<span>{rotateLink.isPending ? "重置中…" : "重置链接"}</span>
							</button>
							<a
								href={shareUrl}
								target="_blank"
								rel="noreferrer"
								className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft px-3 font-semibold text-brand-deep transition hover:bg-indigo-100"
							>
								<span>新窗口预览</span>
								<ExternalLink className="size-3.5" />
							</a>
						</div>
					</>
				) : (
					<div className="py-8 text-xs text-muted">正在生成专属分享链接…</div>
				)}
			</div>
		</DialogShell>
	);
}
