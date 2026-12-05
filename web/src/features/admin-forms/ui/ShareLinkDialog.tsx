import type { FormDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { Button, Card, Input, Separator } from "@heroui/react";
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

/** 分享链接、二维码、口令保护与令牌重置弹窗（HeroUI Modal + Card + Input + Button）。 */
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
			description="所有责任人打开这同一条链接，选择自己的姓名即可看到对应问题并拍照提交"
			footer={
				<Button variant="primary" onPress={onClose}>
					完成
				</Button>
			}
		>
			<div className="space-y-4">
				<div className="flex items-center justify-between rounded-xl border border-border bg-default/40 px-3.5 py-2.5">
					<div className="flex items-center gap-2 text-sm">
						<span className="text-muted">当前状态</span>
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

				<Card>
					<Card.Content className="flex flex-col items-center gap-3 p-4">
						<div className="rounded-xl border border-border bg-white p-3">
							<QRCodeSVG value={shareUrl} size={156} />
						</div>
						<div className="flex w-full items-center gap-2">
							<Input readOnly value={shareUrl} fullWidth className="text-xs" />
							<Button
								size="sm"
								variant="primary"
								onPress={() => void handleCopy()}
								className="shrink-0 whitespace-nowrap"
							>
								{copied ? (
									<Check className="size-4" />
								) : (
									<Copy className="size-4" />
								)}
								{copied ? "已复制" : "复制"}
							</Button>
						</div>
						<div className="flex w-full items-center justify-between text-xs text-muted">
							<a
								href={shareUrl}
								target="_blank"
								rel="noreferrer"
								className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
							>
								新窗口预览填报页
								<ExternalLink className="size-3.5" />
							</a>
							<Button
								size="sm"
								variant="ghost"
								onPress={() => void handleRotate()}
								isDisabled={rotateLink.isPending}
								className="h-7 px-2 text-xs text-muted hover:text-danger"
							>
								<RefreshCw className="size-3.5" />
								重置链接
							</Button>
						</div>
					</Card.Content>
				</Card>

				<Separator />

				<div className="space-y-2.5">
					<div className="flex items-center justify-between">
						<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
							<KeyRound className="size-4 text-muted" />
							<span>访问口令保护</span>
						</div>
						<span className="text-xs text-muted">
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
							className="shrink-0"
						>
							设置
						</Button>
						{form.has_passcode && (
							<Button
								size="sm"
								variant="ghost"
								onPress={() => void handleClearPasscode()}
								isDisabled={updateForm.isPending}
								className="shrink-0"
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
