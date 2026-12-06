import type { FormDTO } from "@entities/form/model/types";
import {
	Alert,
	Button,
	Card,
	Checkbox,
	Chip,
	Input,
	Label,
	Separator,
	Tabs,
	TextArea,
	TextField,
} from "@heroui/react";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { cn } from "@shared/lib/cn";
import { AppSelect } from "@shared/ui/AppSelect";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { SwitchRow } from "@shared/ui/SwitchRow";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	ArrowRight,
	Camera,
	Check,
	CheckCircle2,
	Copy,
	ExternalLink,
	ImagePlus,
	Plus,
	Shuffle,
	Sparkles,
	Trash2,
	Users,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useAdminAssignees,
	useAdminForms,
	useAdminIssues,
	useBatchPasteAssignees,
	useCopyAssignees,
	useCreateForm,
	useCreateIssuesBatch,
	useUpdateForm,
} from "../api/forms-api";

export interface FormSetupWizardProps {
	/** 传入已有表单则进入「继续设置」模式；为空则为「新建表单」 */
	initialForm?: FormDTO;
}

type WizardItemScope = "all" | "selected" | "unassigned";

interface WizardIssueDraft {
	localId: string;
	title: string;
	description: string;
	photos: UploadedPhotoItem[];
	targetScope: WizardItemScope;
	assigneeIds: string[];
}

function createEmptyIssueDraft(
	defaultScope: WizardItemScope = "all",
	defaultAssigneeIds: string[] = [],
): WizardIssueDraft {
	return {
		localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		title: "",
		description: "",
		photos: [],
		targetScope: defaultScope,
		assigneeIds: [...defaultAssigneeIds],
	};
}

const STEPS = [
	{ num: 1, label: "基本信息" },
	{ num: 2, label: "导入责任人" },
	{ num: 3, label: "配置整改问题" },
	{ num: 4, label: "发布并分享" },
] as const;

const SAMPLE_ROSTER = `张建国 一车间
赵敏 安环部
周明 仓储组
李雪 质检部
陈强 二车间
王芳 动力班`;

function randomPasscode6(): string {
	return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * 4 步新建/继续设置向导（全 HeroUI v3 组件）：
 * 1 基本信息 -> 2 导入责任人 -> 3 管理员配置整改问题（支持所有人共用同一套问题或指定多人） -> 4 发布并分享。
 */
export function FormSetupWizard({ initialForm }: FormSetupWizardProps) {
	const navigate = useNavigate();
	const [form, setForm] = useState<FormDTO | null>(initialForm ?? null);
	const [step, setStep] = useState<1 | 2 | 3 | 4>(initialForm ? 2 : 1);

	// Step 1
	const [title, setTitle] = useState(initialForm?.title ?? "");
	const [description, setDescription] = useState(initialForm?.description ?? "");
	const [enablePasscode, setEnablePasscode] = useState(initialForm?.has_passcode ?? false);
	const [passcode, setPasscode] = useState("");

	// Step 2
	const [pasteText, setPasteText] = useState("");
	const [copySourceId, setCopySourceId] = useState("");

	// Step 3（管理员配置整改问题：支持每条问题独立指派，也支持顶部快捷批量套用）
	const [bulkScope, setBulkScope] = useState<WizardItemScope>("all");
	const [bulkAssigneeIds, setBulkAssigneeIds] = useState<string[]>([]);
	const [issueDrafts, setIssueDrafts] = useState<WizardIssueDraft[]>([
		createEmptyIssueDraft("all"),
	]);
	const [requireNote, setRequireNote] = useState(
		initialForm?.require_rectification_note ?? false,
	);

	// Step 4
	const [copied, setCopied] = useState(false);

	const formId = form?.id ?? "";
	const createForm = useCreateForm();
	const updateForm = useUpdateForm(formId);
	const batchPaste = useBatchPasteAssignees(formId);
	const copyAssignees = useCopyAssignees(formId);
	const batchCreateIssues = useCreateIssuesBatch(formId);

	const { data: existingAssignees = [] } = useAdminAssignees(formId);
	const { data: existingIssues = [] } = useAdminIssues(formId, {});
	const { data: allForms = [] } = useAdminForms("", "");

	useEffect(() => {
		if (initialForm && !form) {
			setForm(initialForm);
			setTitle(initialForm.title);
			setDescription(initialForm.description);
			setEnablePasscode(initialForm.has_passcode);
			setRequireNote(initialForm.require_rectification_note);
		}
	}, [initialForm, form]);

	const existingKeys = useMemo(
		() => new Set(existingAssignees.map((a) => `${a.name}\u0000${a.label}`)),
		[existingAssignees],
	);
	const parsedPreview = useMemo(
		() => parseAssigneePaste(pasteText, existingKeys),
		[pasteText, existingKeys],
	);

	const copyableForms = useMemo(
		() =>
			allForms
				.filter((f) => f.id !== formId && f.assignee_count > 0)
				.map((f) => ({
					value: f.id,
					label: `${f.title}（${f.assignee_count} 人）`,
				})),
		[allForms, formId],
	);

	const updateIssueDraft = (
		localId: string,
		updater: (prev: WizardIssueDraft) => WizardIssueDraft,
	) => {
		setIssueDrafts((prev) => prev.map((d) => (d.localId === localId ? updater(d) : d)));
	};

	const toggleBulkAssignee = (id: string) => {
		setBulkAssigneeIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	};

	const toggleDraftAssignee = (localId: string, assigneeId: string) => {
		updateIssueDraft(localId, (prev) => ({
			...prev,
			targetScope: "selected",
			assigneeIds: prev.assigneeIds.includes(assigneeId)
				? prev.assigneeIds.filter((x) => x !== assigneeId)
				: [...prev.assigneeIds, assigneeId],
		}));
	};

	const applyBulkToAllDrafts = () => {
		if (bulkScope === "selected" && bulkAssigneeIds.length === 0) {
			toast.error("请先在上方勾选至少 1 位责任人");
			return;
		}
		if (bulkScope === "all" && existingAssignees.length === 0) {
			toast.error("当前尚未导入责任人，可选择「暂不指派」");
			return;
		}
		setIssueDrafts((prev) =>
			prev.map((d) => ({
				...d,
				targetScope: bulkScope,
				assigneeIds: bulkScope === "selected" ? [...bulkAssigneeIds] : [],
			})),
		);
		toast.success("已套用到下方全部问题草稿");
	};

	const nonEmptyIssueDrafts = useMemo(
		() =>
			issueDrafts.filter(
				(d) =>
					d.title.trim().length > 0 ||
					d.description.trim().length > 0 ||
					d.photos.some((p) => p.status === "done" && Boolean(p.mediaId)),
			),
		[issueDrafts],
	);

	const assignmentPreview = useMemo(() => {
		const counts = new Map<string, number>();
		let unassigned = 0;
		let total = 0;
		let missingAssigneeDrafts = 0;
		for (const d of nonEmptyIssueDrafts) {
			if (d.targetScope === "unassigned") {
				unassigned += 1;
				total += 1;
			} else if (d.targetScope === "all") {
				if (existingAssignees.length === 0) {
					missingAssigneeDrafts += 1;
					continue;
				}
				for (const a of existingAssignees) {
					counts.set(a.id, (counts.get(a.id) ?? 0) + 1);
				}
				total += existingAssignees.length;
			} else {
				const validIds = d.assigneeIds.filter((id) =>
					existingAssignees.some((a) => a.id === id),
				);
				if (validIds.length === 0) {
					missingAssigneeDrafts += 1;
					continue;
				}
				for (const id of validIds) {
					counts.set(id, (counts.get(id) ?? 0) + 1);
				}
				total += validIds.length;
			}
		}
		const byAssignee = existingAssignees
			.map((a) => ({ assignee: a, count: counts.get(a.id) ?? 0 }))
			.filter((x) => x.count > 0);
		return { total, unassigned, byAssignee, missingAssigneeDrafts };
	}, [nonEmptyIssueDrafts, existingAssignees]);

	const hasPhotoUploading = issueDrafts.some((d) =>
		d.photos.some((p) => p.status === "uploading"),
	);

	// Step 1 -> Step 2
	const handleStep1Next = async () => {
		const trimmedTitle = title.trim();
		if (!trimmedTitle) {
			toast.error("请输入表单标题");
			return;
		}
		if (enablePasscode && !form?.has_passcode && passcode.trim().length < 4) {
			toast.error("开启访问口令时请输入至少 4 位口令，或点击「换一个」随机生成");
			return;
		}
		try {
			if (!form) {
				const created = await createForm.mutateAsync({
					collection_mode: "assigned",
					title: trimmedTitle,
					description: description.trim(),
					status: "draft",
					require_rectification_note: requireNote,
					max_photos_per_field: 6,
					passcode: enablePasscode ? passcode.trim() : "",
				});
				setForm(created);
			} else {
				const updated = await updateForm.mutateAsync({
					collection_mode: "assigned",
					title: trimmedTitle,
					description: description.trim(),
					...(enablePasscode
						? passcode.trim()
							? { passcode: passcode.trim() }
							: {}
						: form.has_passcode
							? { passcode: "" }
							: {}),
				});
				setForm(updated);
			}
			setStep(2);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存基本信息失败");
		}
	};

	// Step 2 -> Step 3
	const handleStep2Next = async () => {
		if (!form) return;
		if (parsedPreview.readyCount > 0) {
			try {
				const res = await batchPaste.mutateAsync(pasteText);
				toast.success(
					`已导入 ${res.created.length} 位责任人${res.skipped > 0 ? `（跳过 ${res.skipped} 条重复）` : ""}`,
				);
				setPasteText("");
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "导入责任人失败");
				return;
			}
		}
		const effectiveCount = existingAssignees.length + parsedPreview.readyCount;
		if (effectiveCount === 0) {
			setBulkScope("unassigned");
			setIssueDrafts((prev) =>
				prev.map((d) =>
					d.targetScope === "all" && d.assigneeIds.length === 0
						? { ...d, targetScope: "unassigned" }
						: d,
				),
			);
		}
		setStep(3);
	};

	const handleCopyFromOtherForm = async () => {
		if (!copySourceId) return;
		try {
			const res = await copyAssignees.mutateAsync(copySourceId);
			toast.success(
				`已从历史表单复制 ${res.created.length} 位责任人${res.skipped > 0 ? `（跳过 ${res.skipped} 位重复）` : ""}`,
			);
			setCopySourceId("");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "复制名单失败");
		}
	};

	// 批量提交当前 Step 3 的非空问题草稿（支持每条独立指派 per_item）
	const flushStep3Drafts = async (): Promise<boolean> => {
		if (nonEmptyIssueDrafts.length === 0) return true;
		for (let i = 0; i < nonEmptyIssueDrafts.length; i++) {
			const d = nonEmptyIssueDrafts[i];
			if (d.targetScope === "all" && existingAssignees.length === 0) {
				toast.error("尚未导入责任人，请先返回上一步导入，或将问题设为「暂不指派」");
				return false;
			}
			if (d.targetScope === "selected") {
				const validIds = d.assigneeIds.filter((id) =>
					existingAssignees.some((a) => a.id === id),
				);
				if (validIds.length === 0) {
					toast.error(
						`第 ${i + 1} 条已填写的问题尚未勾选责任人（可勾选责任人或改为「暂不指派」）`,
					);
					return false;
				}
			}
		}

		const payloadIssues = nonEmptyIssueDrafts.map((d) => {
			const trimmedTitle = d.title.trim();
			return {
				...(trimmedTitle ? { title: trimmedTitle } : {}),
				description: d.description.trim(),
				photo_ids: d.photos
					.filter((p) => p.status === "done" && Boolean(p.mediaId))
					.map((p) => p.mediaId as string),
				target_scope: d.targetScope,
				assignee_ids:
					d.targetScope === "selected"
						? d.assigneeIds.filter((id) => existingAssignees.some((a) => a.id === id))
						: undefined,
			};
		});

		const dispatchRes = await batchCreateIssues.mutateAsync({
			target_scope: "per_item",
			issues: payloadIssues,
		});
		const unassignedPart =
			dispatchRes.unassigned_count && dispatchRes.unassigned_count > 0
				? `（含 ${dispatchRes.unassigned_count} 条待认领）`
				: "";
		toast.success(`已保存 ${dispatchRes.created_count} 条整改问题${unassignedPart}`);
		setIssueDrafts([
			createEmptyIssueDraft(existingAssignees.length > 0 ? "all" : "unassigned"),
		]);
		return true;
	};

	const handleStep3SaveBatchAndContinue = async () => {
		if (!form) return;
		if (hasPhotoUploading) {
			toast.error("请等待照片上传完成后再操作");
			return;
		}
		if (nonEmptyIssueDrafts.length === 0) {
			toast.error("请先填写至少 1 条问题后再保存");
			return;
		}
		try {
			await flushStep3Drafts();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存问题批次失败");
		}
	};

	// Step 3 保存草稿 / 发布并分享
	const handleStep3Save = async (publish: boolean) => {
		if (!form) return;
		if (hasPhotoUploading) {
			toast.error("请等待照片上传完成后再操作");
			return;
		}

		try {
			const ok = await flushStep3Drafts();
			if (!ok) return;

			const updated = await updateForm.mutateAsync({
				collection_mode: "assigned",
				description: description.trim(),
				require_rectification_note: requireNote,
				status: publish ? "open" : "draft",
			});
			setForm(updated);

			if (publish) {
				toast.success("表单已发布，可以把链接发给责任人了");
				setStep(4);
			} else {
				toast.success("已保存为草稿");
				await navigate({ to: "/admin", search: { status: "draft" } });
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存配置失败");
		}
	};

	const shareUrl = form ? `${window.location.origin}/f/${form.share_token}` : "";

	const handleCopyShare = async () => {
		if (!shareUrl) return;
		try {
			await navigator.clipboard.writeText(shareUrl);
			setCopied(true);
			toast.success("分享链接已复制，可直接发到微信群");
			setTimeout(() => setCopied(false), 1800);
		} catch {
			toast.error("复制失败，请手动选中复制");
		}
	};

	const savingStep3 = updateForm.isPending || batchCreateIssues.isPending;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 顶部栏 + 4 步进度条 */}
			<header className="shrink-0 border-b border-border px-5 py-4 md:px-8">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<Link
							to="/admin"
							className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted transition hover:bg-default hover:text-foreground"
						>
							<ArrowLeft className="size-3.5" />
							返回列表
						</Link>
						<Separator orientation="vertical" className="h-4" />
						<h1 className="text-base font-semibold tracking-tight text-foreground">
							{initialForm
								? `继续设置 · ${form?.title ?? initialForm.title}`
								: "新建整改表单"}
						</h1>
					</div>

					<ol className="flex flex-wrap items-center gap-1.5 text-xs">
						{STEPS.map((item, idx) => {
							const done = step > item.num;
							const active = step === item.num;
							const clickable = Boolean(form) && item.num <= 3 && step < 4;
							return (
								<li key={item.num} className="flex items-center gap-1.5">
									<Button
										size="sm"
										variant={active ? "primary" : done ? "secondary" : "ghost"}
										isDisabled={!clickable && !active}
										onPress={() => clickable && setStep(item.num)}
										className="h-7 rounded-full px-2.5 text-xs"
									>
										<span className="inline-flex size-4 items-center justify-center rounded-full bg-black/10 text-[10px] font-semibold">
											{done ? <Check className="size-2.5" /> : item.num}
										</span>
										<span>{item.label}</span>
									</Button>
									{idx < STEPS.length - 1 && (
										<span className="text-muted">/</span>
									)}
								</li>
							);
						})}
					</ol>
				</div>
			</header>

			{/* 主体内容区 */}
			<div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
				{/* STEP 1：基本信息 */}
				{step === 1 && (
					<div className="mx-auto max-w-xl space-y-5">
						<div>
							<h2 className="text-lg font-semibold text-foreground">
								先给这次整改起个名字
							</h2>
							<p className="mt-1 text-xs text-muted">
								管理员创建一个表单并配置整改问题，发一条链接给所有责任人，各自打开选择姓名即可提交整改。
							</p>
						</div>

						<Card>
							<Card.Content className="space-y-4 p-5">
								<TextField fullWidth isRequired value={title} onChange={setTitle}>
									<Label>表单标题</Label>
									<Input placeholder="例如：12 月消防安全隐患整改" autoFocus />
								</TextField>

								<TextField fullWidth value={description} onChange={setDescription}>
									<Label>填写须知（选填）</Label>
									<TextArea
										rows={3}
										placeholder="显示在责任人手机表单顶部，例如：请于本周五 18:00 前上传整改后清晰照片。"
									/>
								</TextField>

								<Card variant="secondary">
									<Card.Content className="space-y-3 p-4">
										<SwitchRow
											title="开启访问口令（可选）"
											description="责任人打开链接前需输入口令，免口令时点开即可选姓名"
											isSelected={enablePasscode}
											onChange={(next) => {
												setEnablePasscode(next);
												if (next && !passcode && !form?.has_passcode) {
													setPasscode(randomPasscode6());
												}
											}}
										/>

										{enablePasscode && (
											<div className="flex items-center gap-2 pt-1">
												<Input
													fullWidth
													value={passcode}
													onChange={(e) => setPasscode(e.target.value)}
													placeholder={
														form?.has_passcode
															? "已设置口令（留空则保持不变）"
															: "输入 4–16 位口令"
													}
													className="font-mono tracking-wider"
												/>
												<Button
													size="sm"
													variant="secondary"
													onPress={() => setPasscode(randomPasscode6())}
													className="shrink-0 whitespace-nowrap"
												>
													<Shuffle className="size-3.5" />
													换一个
												</Button>
											</div>
										)}
									</Card.Content>
								</Card>
							</Card.Content>
						</Card>
					</div>
				)}

				{/* STEP 2（B1）：导入责任人 */}
				{step === 2 && (
					<div className="mx-auto max-w-5xl space-y-5">
						<div className="flex flex-wrap items-end justify-between gap-3">
							<div>
								<h2 className="text-lg font-semibold text-foreground">
									导入责任人
								</h2>
								<p className="mt-1 text-xs text-muted">
									把名单直接粘贴进来即可自动识别；重名同事可附带部门或工号区分。
								</p>
							</div>
							{existingAssignees.length > 0 && (
								<Chip color="success" variant="soft" size="sm">
									<Users className="size-3.5" />
									当前表单已有 {existingAssignees.length} 位责任人
								</Chip>
							)}
						</div>

						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							<Card>
								<Card.Header className="flex-row items-center justify-between pb-1">
									<Card.Title>粘贴名单</Card.Title>
									<div className="flex items-center gap-1.5">
										<Button
											size="sm"
											variant="ghost"
											onPress={() => setPasteText(SAMPLE_ROSTER)}
											className="h-7 px-2 text-xs"
										>
											<Sparkles className="size-3" />
											填入示例
										</Button>
										{pasteText && (
											<Button
												size="sm"
												variant="ghost"
												onPress={() => setPasteText("")}
												className="h-7 px-2 text-xs text-muted"
											>
												清空
											</Button>
										)}
									</div>
								</Card.Header>
								<Card.Content className="space-y-3">
									<TextField
										fullWidth
										aria-label="粘贴责任人名单"
										value={pasteText}
										onChange={setPasteText}
									>
										<TextArea
											rows={10}
											placeholder={
												"每行一位：姓名 + 空格 + 部门或工号（可选）\n例如：\n张建国 一车间\n赵敏 安环部\n周明 仓储组"
											}
											className="font-mono text-xs leading-relaxed"
										/>
									</TextField>

									<p className="text-[11px] text-muted">
										支持从微信群、Excel 直接复制粘贴，自动兼容空格、逗号、Tab
										或括号格式。
									</p>

									{copyableForms.length > 0 && (
										<>
											<Separator />
											<div className="flex items-center gap-2">
												<div className="min-w-0 flex-1">
													<AppSelect
														ariaLabel="从历史表单复制名单"
														placeholder="或从历史表单一键复用名单…"
														options={copyableForms}
														value={copySourceId}
														onChange={setCopySourceId}
													/>
												</div>
												<Button
													size="sm"
													variant="secondary"
													isDisabled={
														!copySourceId || copyAssignees.isPending
													}
													onPress={() => void handleCopyFromOtherForm()}
													className="shrink-0 whitespace-nowrap"
												>
													复制名单
												</Button>
											</div>
										</>
									)}
								</Card.Content>
							</Card>

							<Card variant="secondary" className="overflow-hidden p-0">
								<div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
									<span className="text-sm font-semibold text-foreground">
										识别结果
									</span>
									<div className="flex items-center gap-2">
										<Chip size="sm" variant="soft" color="success">
											{parsedPreview.readyCount} 人可导入
										</Chip>
										{parsedPreview.duplicateCount > 0 && (
											<Chip size="sm" variant="soft" color="default">
												{parsedPreview.duplicateCount} 条重复
											</Chip>
										)}
									</div>
								</div>

								<div className="max-h-[340px] flex-1 overflow-y-auto">
									{parsedPreview.rows.length === 0 ? (
										<div className="flex h-64 flex-col items-center justify-center px-6 text-center">
											<p className="text-xs font-medium text-muted">
												在左侧粘贴名单后，这里会实时校验去重
											</p>
											<p className="mt-1 text-[11px] text-muted">
												也可点左上角「填入示例」快速体验
											</p>
										</div>
									) : (
										<table className="w-full text-left text-xs">
											<thead className="sticky top-0 border-b border-border bg-surface-secondary text-[11px] text-muted">
												<tr>
													<th className="w-10 px-3 py-2 font-medium">
														#
													</th>
													<th className="px-3 py-2 font-medium">姓名</th>
													<th className="px-3 py-2 font-medium">
														部门 / 工号
													</th>
													<th className="px-3 py-2 text-right font-medium">
														状态
													</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-border bg-surface">
												{parsedPreview.rows.map((row) => (
													<tr
														key={`${row.index}-${row.name}-${row.label}`}
														className={
															row.status === "duplicate"
																? "opacity-55"
																: ""
														}
													>
														<td className="px-3 py-2 tabular-nums text-muted">
															{row.index}
														</td>
														<td className="px-3 py-2 font-medium text-foreground">
															{row.name}
														</td>
														<td className="px-3 py-2 text-muted">
															{row.label || "—"}
														</td>
														<td className="px-3 py-2 text-right">
															<Chip
																size="sm"
																variant="soft"
																color={
																	row.status === "ready"
																		? "success"
																		: "default"
																}
															>
																{row.status === "ready"
																	? "可导入"
																	: "重复，忽略"}
															</Chip>
														</td>
													</tr>
												))}
											</tbody>
										</table>
									)}
								</div>
							</Card>
						</div>
					</div>
				)}

				{/* STEP 3（管理员配置整改问题 + 实时手机预览） */}
				{step === 3 && (
					<div className="mx-auto max-w-5xl space-y-5">
						<div className="flex flex-wrap items-end justify-between gap-3">
							<div>
								<h2 className="text-lg font-semibold text-foreground">
									配置整改问题
								</h2>
								<p className="mt-1 text-xs text-muted">
									每条问题都可独立指派给不同责任人（例如第 1 题给 A、第 2 题给
									B、第 3
									题暂不指派），也可使用顶部快捷栏一键套用；发布后管理员与普通用户均可随时追加问题。
								</p>
							</div>
							{existingIssues.length > 0 && (
								<Chip size="sm" variant="soft" color="accent">
									表单中已配置 {existingIssues.length} 条问题记录
								</Chip>
							)}
						</div>

						{existingAssignees.length === 0 && (
							<Alert status="warning">
								<Alert.Indicator />
								<Alert.Content>
									<Alert.Title>尚未导入责任人</Alert.Title>
									<Alert.Description>
										你可以返回「上一步」导入责任人名单，也可以先把问题设为「暂不指派（待认领）」并稍后再指派。
									</Alert.Description>
								</Alert.Content>
							</Alert>
						)}

						<div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
							{/* 左栏：快捷批量套用 + 逐条独立指派问题清单 + 必填规则 */}
							<div className="space-y-4">
								<Card>
									<Card.Content className="space-y-3 p-4">
										<div className="flex flex-wrap items-center justify-between gap-2">
											<div>
												<p className="text-sm font-semibold text-foreground">
													1. 快捷批量套用指派（可选）
												</p>
												<p className="text-[11px] text-muted">
													一键将下方所有题目设为同一指派；若需不同人负责不同题，直接改每张问题卡即可。
												</p>
											</div>
											<Button
												size="sm"
												variant="secondary"
												onPress={applyBulkToAllDrafts}
											>
												套用到全部 {issueDrafts.length} 题
											</Button>
										</div>

										<Tabs
											selectedKey={bulkScope}
											onSelectionChange={(k) =>
												setBulkScope(String(k) as WizardItemScope)
											}
										>
											<Tabs.ListContainer>
												<Tabs.List aria-label="快捷批量套用范围">
													{existingAssignees.length > 0 && (
														<Tabs.Tab id="all">
															全部责任人（
															{existingAssignees.length} 人）
															<Tabs.Indicator />
														</Tabs.Tab>
													)}
													{existingAssignees.length > 0 && (
														<Tabs.Tab id="selected">
															指定责任人（{bulkAssigneeIds.length}）
															<Tabs.Indicator />
														</Tabs.Tab>
													)}
													<Tabs.Tab id="unassigned">
														暂不指派（待认领）
														<Tabs.Indicator />
													</Tabs.Tab>
												</Tabs.List>
											</Tabs.ListContainer>

											{existingAssignees.length > 0 && (
												<Tabs.Panel
													id="selected"
													className="space-y-2 pt-2"
												>
													<div className="flex items-center justify-between text-xs text-muted">
														<span>勾选要批量套用的责任人：</span>
														<div className="flex items-center gap-1">
															<Button
																size="sm"
																variant="ghost"
																onPress={() =>
																	setBulkAssigneeIds(
																		existingAssignees.map(
																			(a) => a.id,
																		),
																	)
																}
																className="h-6 px-2 text-xs"
															>
																全选
															</Button>
															<Button
																size="sm"
																variant="ghost"
																onPress={() =>
																	setBulkAssigneeIds([])
																}
																className="h-6 px-2 text-xs"
															>
																清空
															</Button>
														</div>
													</div>
													<div className="grid max-h-32 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-border p-2.5 sm:grid-cols-3">
														{existingAssignees.map((a) => (
															<Checkbox
																key={a.id}
																isSelected={bulkAssigneeIds.includes(
																	a.id,
																)}
																onChange={() =>
																	toggleBulkAssignee(a.id)
																}
															>
																<Checkbox.Content className="flex items-center gap-2">
																	<Checkbox.Control>
																		<Checkbox.Indicator />
																	</Checkbox.Control>
																	<Label className="truncate text-xs font-normal">
																		{a.display_name}
																	</Label>
																</Checkbox.Content>
															</Checkbox>
														))}
													</div>
												</Tabs.Panel>
											)}
										</Tabs>
									</Card.Content>
								</Card>

								{/* 2. 配置问题清单（每条独立指派） */}
								<Card>
									<Card.Header className="flex-row items-center justify-between pb-2">
										<div className="flex items-center gap-2">
											<Card.Title>2. 整改问题清单</Card.Title>
											<Chip size="sm" variant="soft" color="accent">
												共 {issueDrafts.length} 题
											</Chip>
										</div>
										<Button
											size="sm"
											variant="secondary"
											onPress={() =>
												setIssueDrafts((prev) => [
													...prev,
													createEmptyIssueDraft(
														existingAssignees.length > 0
															? bulkScope
															: "unassigned",
														bulkScope === "selected"
															? bulkAssigneeIds
															: [],
													),
												])
											}
											isDisabled={issueDrafts.length >= 50}
										>
											<Plus className="size-3.5" />
											再加一条问题
										</Button>
									</Card.Header>
									<Card.Content className="space-y-3">
										{issueDrafts.map((item, idx) => (
											<Card key={item.localId} variant="secondary">
												<Card.Header className="flex-row items-center justify-between pb-1">
													<div className="flex items-center gap-2">
														<span className="text-xs font-semibold text-foreground">
															问题 #{String(idx + 1).padStart(2, "0")}
														</span>
														<Chip
															size="sm"
															variant="soft"
															color={
																item.targetScope === "unassigned"
																	? "warning"
																	: item.targetScope === "all"
																		? "default"
																		: item.assigneeIds.length >
																				0
																			? "accent"
																			: "danger"
															}
														>
															{item.targetScope === "unassigned"
																? "暂不指派"
																: item.targetScope === "all"
																	? `全员 (${existingAssignees.length})`
																	: item.assigneeIds.length > 0
																		? `已选 ${item.assigneeIds.length} 人`
																		: "未选责任人"}
														</Chip>
													</div>
													<div className="flex items-center gap-1">
														{idx > 0 && (
															<button
																type="button"
																onClick={() => {
																	const prevDraft =
																		issueDrafts[idx - 1];
																	updateIssueDraft(
																		item.localId,
																		(cur) => ({
																			...cur,
																			targetScope:
																				prevDraft.targetScope,
																			assigneeIds: [
																				...prevDraft.assigneeIds,
																			],
																		}),
																	);
																}}
																className="rounded-md px-1.5 py-0.5 text-[11px] text-muted hover:bg-white hover:text-foreground"
															>
																同上一题指派
															</button>
														)}
														{issueDrafts.length > 1 && (
															<Button
																size="sm"
																variant="ghost"
																isIconOnly
																onPress={() =>
																	setIssueDrafts((prev) =>
																		prev.filter(
																			(x) =>
																				x.localId !==
																				item.localId,
																		),
																	)
																}
																aria-label={`删除问题 ${idx + 1}`}
																className="size-7"
															>
																<Trash2 className="size-3.5 text-danger" />
															</Button>
														)}
													</div>
												</Card.Header>
												<Card.Content className="space-y-3 pt-1">
													{/* 每题独立指派栏 */}
													<div className="space-y-2 rounded-xl border border-border bg-white p-2.5">
														<div className="flex flex-wrap items-center justify-between gap-2">
															<span className="text-[11px] font-medium text-muted">
																指派给：
															</span>
															<div className="inline-flex rounded-lg border border-border bg-surface-secondary p-0.5 text-[11px]">
																{existingAssignees.length > 0 && (
																	<button
																		type="button"
																		onClick={() =>
																			updateIssueDraft(
																				item.localId,
																				(prev) => ({
																					...prev,
																					targetScope:
																						"all",
																				}),
																			)
																		}
																		className={cn(
																			"rounded-md px-2 py-0.5 font-medium transition",
																			item.targetScope ===
																				"all"
																				? "bg-white text-zinc-950 shadow-2xs"
																				: "text-zinc-500 hover:text-zinc-900",
																		)}
																	>
																		全员
																	</button>
																)}
																{existingAssignees.length > 0 && (
																	<button
																		type="button"
																		onClick={() =>
																			updateIssueDraft(
																				item.localId,
																				(prev) => ({
																					...prev,
																					targetScope:
																						"selected",
																				}),
																			)
																		}
																		className={cn(
																			"rounded-md px-2 py-0.5 font-medium transition",
																			item.targetScope ===
																				"selected"
																				? "bg-white text-zinc-950 shadow-2xs"
																				: "text-zinc-500 hover:text-zinc-900",
																		)}
																	>
																		指定责任人
																	</button>
																)}
																<button
																	type="button"
																	onClick={() =>
																		updateIssueDraft(
																			item.localId,
																			(prev) => ({
																				...prev,
																				targetScope:
																					"unassigned",
																			}),
																		)
																	}
																	className={cn(
																		"rounded-md px-2 py-0.5 font-medium transition",
																		item.targetScope ===
																			"unassigned"
																			? "bg-white text-zinc-950 shadow-2xs"
																			: "text-zinc-500 hover:text-zinc-900",
																	)}
																>
																	暂不指派
																</button>
															</div>
														</div>

														{item.targetScope === "selected" &&
															existingAssignees.length > 0 && (
																<div className="flex flex-wrap gap-1.5">
																	{existingAssignees.map((a) => {
																		const picked =
																			item.assigneeIds.includes(
																				a.id,
																			);
																		return (
																			<button
																				key={a.id}
																				type="button"
																				onClick={() =>
																					toggleDraftAssignee(
																						item.localId,
																						a.id,
																					)
																				}
																				className={cn(
																					"rounded-full border px-2.5 py-0.5 text-xs transition",
																					picked
																						? "border-accent bg-accent font-medium text-accent-foreground"
																						: "border-border bg-surface-secondary/60 text-foreground hover:border-zinc-400",
																				)}
																			>
																				{a.display_name}
																			</button>
																		);
																	})}
																</div>
															)}
													</div>

													<TextField
														fullWidth
														value={item.title}
														onChange={(val) =>
															updateIssueDraft(
																item.localId,
																(prev) => ({
																	...prev,
																	title: val,
																}),
															)
														}
													>
														<Label className="text-xs text-muted">
															问题标题（选填，便于导出和快速浏览）
														</Label>
														<Input
															maxLength={120}
															placeholder="例如：消防栓箱门未闭合"
															className="text-sm"
														/>
													</TextField>

													<TextField
														fullWidth
														value={item.description}
														onChange={(val) =>
															updateIssueDraft(
																item.localId,
																(prev) => ({
																	...prev,
																	description: val,
																}),
															)
														}
													>
														<Label className="text-xs text-muted">
															问题描述（标题、描述与现场原图至少填一项）
														</Label>
														<TextArea
															rows={2}
															placeholder="例如：检查消防栓箱门是否闭合完好，清理周边堆放杂物并拍全景照"
															className="text-sm"
														/>
													</TextField>

													{formId && (
														<div className="space-y-1">
															<span className="text-xs text-muted">
																问题现场原图（选填，供责任人对照）
															</span>
															<MobilePhotoUploader
																uploadUrl={`/api/v1/admin/forms/${formId}/media`}
																value={item.photos}
																onChange={(nextPhotos) =>
																	updateIssueDraft(
																		item.localId,
																		(prev) => ({
																			...prev,
																			photos: nextPhotos,
																		}),
																	)
																}
																maxCount={6}
																compact
															/>
														</div>
													)}
												</Card.Content>
											</Card>
										))}

										{/* 本批指派分布实时汇总 */}
										{nonEmptyIssueDrafts.length > 0 && (
											<div className="space-y-1.5 rounded-xl border border-border bg-surface-secondary/50 px-3.5 py-2.5 text-xs">
												<div className="flex flex-wrap items-center justify-between gap-2">
													<span className="font-medium text-foreground">
														本批预计生成 {assignmentPreview.total}{" "}
														条整改记录
													</span>
													{assignmentPreview.missingAssigneeDrafts >
														0 && (
														<span className="font-medium text-danger">
															{
																assignmentPreview.missingAssigneeDrafts
															}{" "}
															题尚未指定责任人
														</span>
													)}
												</div>
												<div className="flex flex-wrap gap-1.5 text-[11px]">
													{assignmentPreview.byAssignee.map((row) => (
														<Chip
															key={row.assignee.id}
															size="sm"
															variant="soft"
															color="default"
														>
															{row.assignee.name} ×{row.count}
														</Chip>
													))}
													{assignmentPreview.unassigned > 0 && (
														<Chip
															size="sm"
															variant="soft"
															color="warning"
														>
															待认领 ×{assignmentPreview.unassigned}
														</Chip>
													)}
												</div>
											</div>
										)}

										<div className="flex flex-wrap gap-2">
											<Button
												variant="outline"
												className="flex-1"
												onPress={() =>
													setIssueDrafts((prev) => [
														...prev,
														createEmptyIssueDraft(
															existingAssignees.length > 0
																? bulkScope
																: "unassigned",
															bulkScope === "selected"
																? bulkAssigneeIds
																: [],
														),
													])
												}
												isDisabled={issueDrafts.length >= 50}
											>
												<Plus className="size-4" />
												继续添加一条问题
											</Button>
											{nonEmptyIssueDrafts.length > 0 && (
												<Button
													variant="secondary"
													onPress={() =>
														void handleStep3SaveBatchAndContinue()
													}
													isDisabled={savingStep3 || hasPhotoUploading}
												>
													保存并继续添加下一批
												</Button>
											)}
										</div>
									</Card.Content>
								</Card>

								{/* 3. 填报规则 */}
								<Card>
									<Card.Content className="space-y-4 p-4">
										<SwitchRow
											title="要求责任人必填整改说明"
											description="开启后，责任人每项除上传整改后照片外，还须填写整改文字说明"
											isSelected={requireNote}
											onChange={setRequireNote}
										/>

										<Separator />

										<TextField
											fullWidth
											value={description}
											onChange={setDescription}
										>
											<Label>填写须知（显示在手机表单顶部）</Label>
											<TextArea
												rows={2}
												placeholder="例如：请务必拍摄完整清晰照片，避免反光模糊。"
											/>
										</TextField>
									</Card.Content>
								</Card>
							</div>

							{/* 右栏：实时手机预览 */}
							<div className="space-y-2">
								<p className="text-xs font-semibold text-muted">
									责任人手机上看到的
								</p>
								<div className="mx-auto w-full max-w-[320px] rounded-[28px] border-[5px] border-zinc-900 bg-[#f5f5f7] p-3 shadow-sm">
									<div className="mx-auto mb-2.5 h-1 w-14 rounded-full bg-zinc-300" />
									<Card className="space-y-3 p-3.5">
										<div className="border-b border-border pb-2.5">
											<p className="text-xs font-semibold text-foreground">
												{title.trim() || "整改表单标题"}
											</p>
											{description.trim() && (
												<p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted">
													{description.trim()}
												</p>
											)}
										</div>

										<div className="space-y-2.5">
											{(nonEmptyIssueDrafts.length > 0
												? nonEmptyIssueDrafts.slice(0, 2)
												: [
														{
															localId: "preview-1",
															title: "消防栓箱门未闭合",
															description:
																"示例：消防栓箱门无法闭合且周边堆放杂物，请清理后拍全景照",
															photos: [],
															targetScope: "all" as const,
															assigneeIds: [],
														},
													]
											).map((d, idx) => (
												<div
													key={d.localId}
													className="space-y-2 rounded-xl border border-border bg-surface-secondary p-2.5"
												>
													<div className="flex items-center justify-between">
														<span className="text-[11px] font-semibold text-foreground">
															问题 #{idx + 1}
														</span>
														<Chip
															size="sm"
															variant="soft"
															color="warning"
														>
															待整改
														</Chip>
													</div>
													{d.title.trim() && (
														<p className="text-xs font-semibold text-foreground">
															{d.title.trim()}
														</p>
													)}
													<p className="text-[11px] leading-relaxed text-foreground">
														{d.description.trim() ||
															(d.title.trim()
																? ""
																: "（已附问题现场原图）")}
													</p>
													<div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[10px]">
														<span className="rounded-md px-2 py-0.5 text-muted">
															部分整改
														</span>
														<span className="rounded-md bg-zinc-900 px-2 py-0.5 font-medium text-white">
															完全整改
														</span>
													</div>
													<div className="space-y-1">
														<p className="text-[10px] font-medium text-muted">
															整改后照片 *
														</p>
														<div className="grid grid-cols-3 gap-1.5">
															<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white text-[10px] text-muted">
																<Camera className="mb-0.5 size-3.5" />
																拍照
															</div>
															<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white text-[10px] text-muted">
																<ImagePlus className="mb-0.5 size-3.5" />
																相册
															</div>
														</div>
													</div>
													<p className="text-[10px] text-muted">
														整改说明（{requireNote ? "必填" : "选填"}）
													</p>
												</div>
											))}
											{nonEmptyIssueDrafts.length > 2 && (
												<p className="text-center text-[10px] text-muted">
													…还有 {nonEmptyIssueDrafts.length - 2} 条问题
												</p>
											)}
										</div>

										<div className="rounded-xl bg-zinc-900 py-2 text-center text-xs font-medium text-white">
											统一提交整改
										</div>
									</Card>
								</div>
							</div>
						</div>
					</div>
				)}

				{/* STEP 4：发布并分享 */}
				{step === 4 && form && (
					<div className="mx-auto max-w-lg space-y-5 py-4">
						<div className="text-center">
							<div className="mx-auto flex size-12 items-center justify-center rounded-full bg-zinc-900 text-white">
								<CheckCircle2 className="size-6" />
							</div>
							<h2 className="mt-3 text-lg font-semibold text-foreground">
								表单已发布，可以发给责任人了
							</h2>
							<p className="mt-1 text-xs text-muted">
								将下面这条通用链接发到微信群，所有责任人打开后选择自己姓名，就能看到你配置好的问题并拍照提交。
							</p>
						</div>

						<Card variant="secondary">
							<Card.Content className="space-y-4 p-5">
								<div className="flex flex-col items-center gap-3 sm:flex-row">
									<div className="rounded-xl border border-border bg-white p-2.5">
										<QRCodeSVG value={shareUrl} size={104} />
									</div>
									<div className="min-w-0 flex-1 space-y-2">
										<p className="text-sm font-semibold text-foreground">
											{form.title}
										</p>
										<p className="text-xs text-muted">
											已导入 {existingAssignees.length} 位责任人 ·{" "}
											{form.has_passcode
												? "已开启访问口令"
												: "免口令直接访问"}
										</p>
										<div className="flex items-center gap-2">
											<Input
												readOnly
												value={shareUrl}
												fullWidth
												className="bg-surface font-mono text-xs"
											/>
											<Button
												size="sm"
												variant="primary"
												onPress={() => void handleCopyShare()}
												className="shrink-0"
											>
												{copied ? (
													<Check className="size-3.5" />
												) : (
													<Copy className="size-3.5" />
												)}
												{copied ? "已复制" : "复制"}
											</Button>
										</div>
									</div>
								</div>

								<Separator />

								<div className="flex flex-wrap items-center justify-between gap-2">
									<a
										href={shareUrl}
										target="_blank"
										rel="noreferrer"
										className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
									>
										在新窗口体验手机填报页
										<ExternalLink className="size-3.5" />
									</a>
									<Button
										size="sm"
										variant="primary"
										onPress={() =>
											void navigate({
												to: "/admin/forms/$formId",
												params: { formId: form.id },
											})
										}
									>
										进入表单工作台
										<ArrowRight className="size-3.5" />
									</Button>
								</div>
							</Card.Content>
						</Card>
					</div>
				)}
			</div>

			{/* 底部动作栏 */}
			{step < 4 && (
				<footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3.5 md:px-8">
					<div>
						{step === 1 ? (
							<Button variant="ghost" onPress={() => void navigate({ to: "/admin" })}>
								取消
							</Button>
						) : (
							<Button
								variant="ghost"
								onPress={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1))}
							>
								<ArrowLeft className="size-3.5" />
								上一步
							</Button>
						)}
					</div>

					<p className="hidden text-xs text-muted sm:block">
						{step === 2
							? "导入后还可以随时增删责任人"
							: step === 3
								? "发布后还可随时在工作台追加或修改问题"
								: "先保存为草稿，配置完责任人与问题后再发布"}
					</p>

					<div className="flex items-center gap-2">
						{step === 1 && (
							<Button
								variant="primary"
								onPress={() => void handleStep1Next()}
								isDisabled={createForm.isPending || updateForm.isPending}
							>
								下一步：导入责任人
								<ArrowRight className="size-3.5" />
							</Button>
						)}

						{step === 2 && (
							<Button
								variant="primary"
								onPress={() => void handleStep2Next()}
								isDisabled={batchPaste.isPending}
							>
								{parsedPreview.readyCount > 0
									? `导入 ${parsedPreview.readyCount} 人，下一步`
									: existingAssignees.length > 0
										? "下一步：配置整改问题"
										: "暂不导入，下一步"}
								<ArrowRight className="size-3.5" />
							</Button>
						)}

						{step === 3 && (
							<>
								<Button
									variant="secondary"
									onPress={() => void handleStep3Save(false)}
									isDisabled={savingStep3 || hasPhotoUploading}
								>
									保存草稿
								</Button>
								<Button
									variant="primary"
									onPress={() => void handleStep3Save(true)}
									isDisabled={savingStep3 || hasPhotoUploading}
								>
									{savingStep3 ? "正在发布…" : "发布并分享"}
									<ArrowRight className="size-3.5" />
								</Button>
							</>
						)}
					</div>
				</footer>
			)}
		</div>
	);
}
