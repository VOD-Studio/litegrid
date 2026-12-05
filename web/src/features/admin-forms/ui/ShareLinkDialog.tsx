import type { AssigneeDTO, FormDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { Button, Input, Separator, Switch } from "@heroui/react";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { Check, Copy, ExternalLink, RefreshCw, Shuffle } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRotateShareLink, useUpdateForm } from "../api/forms-api";

export interface ShareLinkDialogProps {
	open: boolean;
	onClose: () => void;
	form: FormDTO;
	/** 可选责任人名单，用于生成单人直达链接（设计稿 A4） */
	assignees?: AssigneeDTO[];
}

function generateRandomPasscode(): string {
	const arr = new Uint32Array(1);
	if (typeof crypto !== "undefined" && crypto.getRandomValues) {
		crypto.getRandomValues(arr);
		return String(100000 + (arr[0] % 900000));
	}
	return String(Math.floor(100000 + Math.random() * 900000));
}

/** A4 分享链接弹窗：通用链接 + 二维码 + 6 位访问口令开关/换一个 + 单人直达链接 + 重置链接。 */
export function ShareLinkDialog({ open, onClose, form, assignees = [] }: ShareLinkDialogProps) {
	const [copiedMain, setCopiedMain] = useState(false);
	const [copiedDirect, setCopiedDirect] = useState(false);
	const [passcodeEnabled, setPasscodeEnabled] = useState(form.has_passcode);
	const [passcodeInput, setPasscodeInput] = useState("");
	const [selectedAssigneeId, setSelectedAssigneeId] = useState<string>(assignees[0]?.id ?? "");

	const updateForm = useUpdateForm(form.id);
	const rotateLink = useRotateShareLink(form.id);

	useEffect(() => {
		if (open) {
			setPasscodeEnabled(form.has_passcode);
			setPasscodeInput("");
			if (!selectedAssigneeId && assignees.length > 0) {
				setSelectedAssigneeId(assignees[0].id);
			}
		}
	}, [open, form.has_passcode, assignees, selectedAssigneeId]);

	const shareUrl = `${window.location.origin}/f/${form.share_token}`;
	const directUrl = selectedAssigneeId ? `${shareUrl}?a=${selectedAssigneeId}` : shareUrl;

	const copyText = async (text: string, which: "main" | "direct") => {
		try {
			await navigator.clipboard.writeText(text);
			if (which === "main") {
				setCopiedMain(true);
				toast.success("通用分享链接已复制，可直接发到微信群");
				setTimeout(() => setCopiedMain(false), 1800);
			} else {
				setCopiedDirect(true);
				toast.success("单人直达链接已复制");
				setTimeout(() => setCopiedDirect(false), 1800);
			}
		} catch {
			toast.error("复制失败，请手动选中复制");
		}
	};

	const handleTogglePasscode = async (next: boolean) => {
		setPasscodeEnabled(next);
		if (!next) {
			if (form.has_passcode) {
				try {
					await updateForm.mutateAsync({ passcode: "" });
					setPasscodeInput("");
					toast.success("已关闭访问口令");
				} catch (err) {
					setPasscodeEnabled(true);
					toast.error(err instanceof Error ? err.message : "关闭口令失败");
				}
			}
			return;
		}
		const generated = passcodeInput.trim() || generateRandomPasscode();
		setPasscodeInput(generated);
		try {
			await updateForm.mutateAsync({ passcode: generated });
			toast.success(`已开启访问口令：${generated}`);
		} catch (err) {
			setPasscodeEnabled(false);
			toast.error(err instanceof Error ? err.message : "开启口令失败");
		}
	};

	const handleSavePasscode = async (value?: string) => {
		const trimmed = (value ?? passcodeInput).trim();
		if (trimmed.length < 4 || trimmed.length > 16) {
			toast.error("访问口令需为 4–16 位字符");
			return;
		}
		try {
			await updateForm.mutateAsync({ passcode: trimmed });
			setPasscodeEnabled(true);
			toast.success(`已更新访问口令：${trimmed}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "更新口令失败");
		}
	};

	const handleRotate = async () => {
		if (!window.confirm("重置链接后，旧链接与旧二维码将立即失效，确认继续？")) return;
		try {
			await rotateLink.mutateAsync();
			toast.success("已生成新的分享链接");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "重置链接失败");
		}
	};

	const assigneeOptions = assignees.map((a) => ({
		value: a.id,
		label: a.label ? `${a.name} · ${a.label}` : a.name,
	}));

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="分享链接"
			description="发一条链接到工作群，所有责任人打开后各自选择姓名填报"
			size="md"
			footer={
				<Button onPress={onClose} className="bg-zinc-900 text-white hover:bg-zinc-800">
					完成
				</Button>
			}
		>
			<div className="space-y-5">
				{form.status !== "open" && (
					<div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs">
						<div className="flex items-center gap-2">
							<span className="text-amber-800">当前状态：</span>
							<FormStatusBadge status={form.status} />
						</div>
						<Button
							size="sm"
							onPress={() =>
								updateForm.mutate(
									{ status: "open" },
									{ onSuccess: () => toast.success("已开启收集") },
								)
							}
							className="h-7 bg-zinc-900 px-3 text-xs text-white"
						>
							立即开启收集
						</Button>
					</div>
				)}

				{/* 通用链接 + 二维码 */}
				<div className="space-y-2.5">
					<div className="flex items-center justify-between">
						<span className="text-xs font-semibold text-zinc-900">通用链接</span>
						<a
							href={shareUrl}
							target="_blank"
							rel="noreferrer"
							className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900"
						>
							新窗口预览
							<ExternalLink className="size-3" />
						</a>
					</div>

					<div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 sm:flex-row sm:items-center">
						<div className="shrink-0 self-center rounded-lg border border-zinc-200 bg-white p-2">
							<QRCodeSVG value={shareUrl} size={92} />
						</div>
						<div className="min-w-0 flex-1 space-y-2">
							<p className="text-xs text-zinc-500">
								所有人共用这一条链接或扫码进入，无需注册登录。
							</p>
							<div className="flex items-center gap-2">
								<Input
									readOnly
									value={shareUrl}
									fullWidth
									className="bg-white font-mono text-xs"
								/>
								<Button
									size="sm"
									onPress={() => void copyText(shareUrl, "main")}
									className="shrink-0 bg-zinc-900 text-white hover:bg-zinc-800"
								>
									{copiedMain ? (
										<Check className="size-3.5" />
									) : (
										<Copy className="size-3.5" />
									)}
									{copiedMain ? "已复制" : "复制"}
								</Button>
							</div>
						</div>
					</div>
				</div>

				<Separator />

				{/* 访问口令 */}
				<div className="space-y-3">
					<Switch
						isSelected={passcodeEnabled}
						onChange={(next) => void handleTogglePasscode(next)}
						isDisabled={updateForm.isPending}
						className="flex w-full items-center justify-between gap-3"
					>
						<div className="space-y-0.5">
							<p className="text-xs font-semibold text-zinc-900">访问口令</p>
							<p className="text-xs text-zinc-500">
								开启后打开链接需先输入口令，防止外部误访问
							</p>
						</div>
						<Switch.Content>
							<Switch.Control>
								<Switch.Thumb />
							</Switch.Control>
						</Switch.Content>
					</Switch>

					{passcodeEnabled && (
						<div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
							<Input
								fullWidth
								value={passcodeInput}
								placeholder={
									form.has_passcode
										? "已设置口令（输入新口令覆盖）"
										: "输入 4-16 位口令"
								}
								onChange={(e) => setPasscodeInput(e.target.value)}
								className="bg-white font-mono text-sm tracking-wider"
							/>
							<Button
								size="sm"
								variant="secondary"
								onPress={() => {
									const nextCode = generateRandomPasscode();
									setPasscodeInput(nextCode);
									void handleSavePasscode(nextCode);
								}}
								isDisabled={updateForm.isPending}
								className="shrink-0 whitespace-nowrap"
							>
								<Shuffle className="size-3.5" />
								换一个
							</Button>
							{passcodeInput.trim().length >= 4 && (
								<Button
									size="sm"
									onPress={() => void handleSavePasscode()}
									isDisabled={updateForm.isPending}
									className="shrink-0 bg-zinc-900 text-white"
								>
									保存
								</Button>
							)}
						</div>
					)}
				</div>

				{/* 单人直达链接 */}
				{assigneeOptions.length > 0 && (
					<>
						<Separator />
						<div className="space-y-2">
							<div>
								<p className="text-xs font-semibold text-zinc-900">单人直达链接</p>
								<p className="text-xs text-zinc-500">
									发给某位责任人时，打开后直接进入本人整改页，省去选人一步
								</p>
							</div>
							<div className="flex items-center gap-2">
								<div className="min-w-0 flex-1">
									<AppSelect
										ariaLabel="选择责任人生成直达链接"
										options={assigneeOptions}
										value={selectedAssigneeId}
										onChange={setSelectedAssigneeId}
									/>
								</div>
								<Button
									size="sm"
									variant="secondary"
									onPress={() => void copyText(directUrl, "direct")}
									className="shrink-0 whitespace-nowrap"
								>
									{copiedDirect ? (
										<Check className="size-3.5" />
									) : (
										<Copy className="size-3.5" />
									)}
									{copiedDirect ? "已复制" : "复制直达链接"}
								</Button>
							</div>
						</div>
					</>
				)}

				<Separator />

				{/* 重置链接 */}
				<div className="flex items-center justify-between gap-3">
					<div>
						<p className="text-xs font-semibold text-zinc-900">重置链接</p>
						<p className="text-xs text-zinc-500">
							链接外泄时可立即作废旧链接，已提交数据不受影响
						</p>
					</div>
					<Button
						size="sm"
						variant="danger-soft"
						onPress={() => void handleRotate()}
						isDisabled={rotateLink.isPending}
						className="shrink-0 whitespace-nowrap"
					>
						<RefreshCw className="size-3.5" />
						重置链接…
					</Button>
				</div>
			</div>
		</DialogShell>
	);
}
