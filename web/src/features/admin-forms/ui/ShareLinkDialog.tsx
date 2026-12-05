import type { FormDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { Button, Input } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { Check, Copy, ExternalLink, KeyRound, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { toast } from "sonner";
import { useRotateShareLink, useUpdateForm } from "../api/forms-api";

export interface ShareLinkDialogProps {
	open: boolean;
	onClose: () => void;
	form: FormDTO;
}

/** 分享链接、二维码、口令保护与令牌重置弹窗 */
export function ShareLinkDialog({ open, onClose, form }: ShareLinkDialogProps) {
	const [copied, setCopied] = useState(false);
	const [passcodeInput, setPasscodeInput] = useState("");
	const updateForm = useUpdateForm(form.id);
	const rotateLink = useRotateShareLink(form.id);

	const shareUrl = `${window.location.origin}/f/${form.share_token}`;

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(shareUrl);
			setCopied(true);
			toast.success("分享链接已复制，可直接发到微信群");
			setTimeout(() => setCopied(false), 1800);
		} catch {
			toast.error("复制失败，请手动选中复制");
		}
	};

	const handleRotate = async () => {
		if (!window.confirm("重置链接后，旧分享链接将立即失效，确认继续？")) return;
		try {
			await rotateLink.mutateAsync();
			toast.success("已生成新的分享链接");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "重置链接失败");
		}
	};

	const handleSetPasscode = async () => {
		const trimmed = passcodeInput.trim();
		if (trimmed.length < 4 || trimmed.length > 16) {
			toast.error("访问口令需为 4–16 位字符");
			return;
		}
		try {
			await updateForm.mutateAsync({ passcode: trimmed });
			setPasscodeInput("");
			toast.success("已更新表单访问口令");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "设置口令失败");
		}
	};

	const handleClearPasscode = async () => {
		try {
			await updateForm.mutateAsync({ passcode: "" });
			toast.success("已关闭访问口令保护");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "清除口令失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="分享填报链接"
			description="发给责任人后，在手机浏览器或微信内免登录选择姓名即可上传整改照片"
			footer={
				<Button variant="primary" onPress={onClose}>
					完成
				</Button>
			}
		>
			<div className="space-y-5">
				<div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5">
					<div className="flex items-center gap-2 text-sm">
						<span className="text-zinc-500">当前状态</span>
						<FormStatusBadge status={form.status} />
					</div>
					{form.status !== "open" && (
						<Button
							size="sm"
							variant="primary"
							onPress={() =>
								updateForm.mutate(
									{ status: "open" },
									{ onSuccess: () => toast.success("已切换为收集中") },
								)
							}
						>
							立即开启收集
						</Button>
					)}
				</div>

				<div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
					<div className="rounded-xl border border-zinc-100 bg-white p-3 shadow-2xs">
						<QRCodeSVG value={shareUrl} size={156} />
					</div>
					<div className="flex w-full items-center gap-2">
						<input
							readOnly
							value={shareUrl}
							className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-700"
						/>
						<Button size="sm" variant="primary" onPress={() => void handleCopy()}>
							{copied ? <Check className="size-4" /> : <Copy className="size-4" />}
							{copied ? "已复制" : "复制"}
						</Button>
					</div>
					<div className="flex w-full items-center justify-between text-xs text-zinc-500">
						<a
							href={shareUrl}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
						>
							新窗口预览填报页
							<ExternalLink className="size-3.5" />
						</a>
						<button
							type="button"
							onClick={() => void handleRotate()}
							disabled={rotateLink.isPending}
							className="inline-flex items-center gap-1 text-zinc-500 hover:text-red-600"
						>
							<RefreshCw className="size-3.5" />
							重置链接
						</button>
					</div>
				</div>

				<div className="space-y-2.5 rounded-xl border border-zinc-200 p-3.5">
					<div className="flex items-center justify-between">
						<div className="flex items-center gap-1.5 text-sm font-medium text-zinc-800">
							<KeyRound className="size-4 text-zinc-500" />
							<span>访问口令保护</span>
						</div>
						<span className="text-xs text-zinc-500">
							{form.has_passcode ? "已启用" : "未启用（免密）"}
						</span>
					</div>
					<div className="flex items-center gap-2">
						<Input
							fullWidth
							placeholder="输入 4–16 位访问口令"
							value={passcodeInput}
							onChange={(e) => setPasscodeInput(e.target.value)}
						/>
						<Button
							size="sm"
							variant="secondary"
							onPress={() => void handleSetPasscode()}
							isDisabled={updateForm.isPending}
						>
							设置
						</Button>
						{form.has_passcode && (
							<Button
								size="sm"
								variant="ghost"
								onPress={() => void handleClearPasscode()}
								isDisabled={updateForm.isPending}
							>
								清除
							</Button>
						)}
					</div>
				</div>
			</div>
		</DialogShell>
	);
}
