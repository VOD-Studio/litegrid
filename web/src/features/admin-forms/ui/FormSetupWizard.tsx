import type { CollectionMode, FormDTO } from "@entities/form/model/types";
import { Button, Input, Switch, TextArea } from "@heroui/react";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { cn } from "@shared/lib/cn";
import { AppSelect } from "@shared/ui/AppSelect";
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
	Shuffle,
	Sparkles,
	Users,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useAdminAssignees,
	useAdminForms,
	useBatchPasteAssignees,
	useCopyAssignees,
	useCreateForm,
	useUpdateForm,
} from "../api/forms-api";

export interface FormSetupWizardProps {
	/** 传入已有表单则进入「继续设置」模式；为空则为「新建表单」 */
	initialForm?: FormDTO;
}

const STEPS = [
	{ num: 1, label: "基本信息" },
	{ num: 2, label: "导入责任人" },
	{ num: 3, label: "填报内容" },
	{ num: 4, label: "发布并分享" },
] as const;

const SAMPLE_ROSTER = `张建国 一车间
赵敏 安环部
周明 仓储组
李雪 质检部
陈强 二车间
王芳 动力班
张建国 一车间`;

function randomPasscode6(): string {
	return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * 4 步新建/继续设置向导（设计稿 B1 导入责任人 + B2 填报内容与手机实时预览）。
 */
export function FormSetupWizard({ initialForm }: FormSetupWizardProps) {
	const navigate = useNavigate();
	const [form, setForm] = useState<FormDTO | null>(initialForm ?? null);
	const [step, setStep] = useState<1 | 2 | 3 | 4>(initialForm ? 2 : 1);

	// Step 1 状态
	const [title, setTitle] = useState(initialForm?.title ?? "");
	const [description, setDescription] = useState(initialForm?.description ?? "");
	const [enablePasscode, setEnablePasscode] = useState(initialForm?.has_passcode ?? false);
	const [passcode, setPasscode] = useState("");

	// Step 2 状态
	const [pasteText, setPasteText] = useState("");
	const [copySourceId, setCopySourceId] = useState("");

	// Step 3 状态
	const [collectionMode, setCollectionMode] = useState<CollectionMode>(
		initialForm?.collection_mode ?? "self_report",
	);
	const [requireNote, setRequireNote] = useState(
		initialForm?.require_rectification_note ?? false,
	);
	const [maxItems, setMaxItems] = useState<number>(initialForm?.max_items_per_assignee ?? 0);

	// Step 4 状态
	const [copied, setCopied] = useState(false);

	const formId = form?.id ?? "";
	const createForm = useCreateForm();
	const updateForm = useUpdateForm(formId);
	const batchPaste = useBatchPasteAssignees(formId);
	const copyAssignees = useCopyAssignees(formId);
	const { data: existingAssignees = [] } = useAdminAssignees(formId);
	const { data: allForms = [] } = useAdminForms("", "");

	useEffect(() => {
		if (initialForm && !form) {
			setForm(initialForm);
			setTitle(initialForm.title);
			setDescription(initialForm.description);
			setEnablePasscode(initialForm.has_passcode);
			setCollectionMode(initialForm.collection_mode);
			setRequireNote(initialForm.require_rectification_note);
			setMaxItems(initialForm.max_items_per_assignee);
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

	// Step 1 -> Step 2
	const handleStep1Next = async () => {
		const trimmedTitle = title.trim();
		if (!trimmedTitle) {
			toast.error("请输入表单标题");
			return;
		}
		if (enablePasscode && !form?.has_passcode && passcode.trim().length < 4) {
			toast.error("开启访问口令时请输入至少 4 位口令，或点击随机生成");
			return;
		}
		try {
			if (!form) {
				const created = await createForm.mutateAsync({
					collection_mode: collectionMode,
					title: trimmedTitle,
					description: description.trim(),
					status: "draft",
					require_rectification_note: requireNote,
					max_items_per_assignee: maxItems,
					max_photos_per_field: 6,
					passcode: enablePasscode ? passcode.trim() : "",
				});
				setForm(created);
			} else {
				const updated = await updateForm.mutateAsync({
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

	// Step 3 保存草稿 / 发布并分享
	const handleStep3Save = async (publish: boolean) => {
		if (!form) return;
		try {
			const updated = await updateForm.mutateAsync({
				collection_mode: collectionMode,
				description: description.trim(),
				require_rectification_note: requireNote,
				max_items_per_assignee: maxItems,
				status: publish ? "open" : "draft",
			});
			setForm(updated);
			if (publish) {
				toast.success("表单已发布，可立即分享给责任人");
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

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 顶部栏 + 4 步进度条 */}
			<header className="shrink-0 border-b border-zinc-200/80 px-5 py-4 md:px-8">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<Link
							to="/admin"
							className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
						>
							<ArrowLeft className="size-3.5" />
							返回列表
						</Link>
						<div className="h-4 w-px bg-zinc-200" />
						<h1 className="text-base font-semibold tracking-tight text-zinc-950">
							{initialForm
								? `继续设置 · ${form?.title ?? initialForm.title}`
								: "新建整改表单"}
						</h1>
					</div>

					{/* 4 步横向 Stepper */}
					<ol className="flex flex-wrap items-center gap-1.5 text-xs">
						{STEPS.map((item, idx) => {
							const done = step > item.num;
							const active = step === item.num;
							const clickable = Boolean(form) && item.num <= 3 && step < 4;
							return (
								<li key={item.num} className="flex items-center gap-1.5">
									<button
										type="button"
										disabled={!clickable}
										onClick={() => clickable && setStep(item.num)}
										className={cn(
											"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition",
											active
												? "bg-zinc-900 font-medium text-white"
												: done
													? "bg-emerald-50 font-medium text-emerald-700"
													: "text-zinc-400",
											clickable &&
												!active &&
												"hover:bg-zinc-100 hover:text-zinc-700",
										)}
									>
										<span
											className={cn(
												"flex size-4 items-center justify-center rounded-full text-[10px] font-semibold",
												active
													? "bg-white/20 text-white"
													: done
														? "bg-emerald-500 text-white"
														: "bg-zinc-200 text-zinc-500",
											)}
										>
											{done ? <Check className="size-2.5" /> : item.num}
										</span>
										<span className="whitespace-nowrap">{item.label}</span>
									</button>
									{idx < STEPS.length - 1 && (
										<span className="text-zinc-300">/</span>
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
					<div className="mx-auto max-w-xl space-y-6">
						<div>
							<h2 className="text-lg font-semibold text-zinc-950">
								先给这次整改起个名字
							</h2>
							<p className="mt-1 text-xs text-zinc-500">
								一次整改收集对应 1 个表单和 1
								条分享链接，所有人打开这同一条链接各自提交。
							</p>
						</div>

						<div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-5">
							<div className="space-y-1.5">
								<label
									htmlFor="wizard-title"
									className="text-xs font-semibold text-zinc-900"
								>
									表单标题 <span className="text-rose-500">*</span>
								</label>
								<Input
									id="wizard-title"
									fullWidth
									value={title}
									onChange={(e) => setTitle(e.target.value)}
									placeholder="例如：12 月消防隐患整改"
									autoFocus
								/>
							</div>

							<div className="space-y-1.5">
								<label
									htmlFor="wizard-desc"
									className="text-xs font-semibold text-zinc-900"
								>
									填写须知（选填）
								</label>
								<TextArea
									id="wizard-desc"
									fullWidth
									rows={3}
									value={description}
									onChange={(e) => setDescription(e.target.value)}
									placeholder="显示在责任人手机表单顶部，例如：请于本周五 18:00 前上传现场与整改后清晰对比照。"
								/>
							</div>

							<div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5">
								<Switch
									isSelected={enablePasscode}
									onChange={(next) => {
										setEnablePasscode(next);
										if (next && !passcode && !form?.has_passcode) {
											setPasscode(randomPasscode6());
										}
									}}
									className="flex w-full items-center justify-between gap-3"
								>
									<div>
										<p className="text-xs font-semibold text-zinc-900">
											开启访问口令（可选）
										</p>
										<p className="mt-0.5 text-[11px] text-zinc-500">
											责任人打开链接前需输入口令，免口令时点开即可选姓名
										</p>
									</div>
									<Switch.Content>
										<Switch.Control>
											<Switch.Thumb />
										</Switch.Control>
									</Switch.Content>
								</Switch>

								{enablePasscode && (
									<div className="mt-3 flex items-center gap-2">
										<Input
											fullWidth
											value={passcode}
											onChange={(e) => setPasscode(e.target.value)}
											placeholder={
												form?.has_passcode
													? "已设置口令（留空则保持不变）"
													: "输入 4-16 位口令"
											}
											className="bg-white font-mono tracking-wider"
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
							</div>
						</div>
					</div>
				)}

				{/* STEP 2（设计稿 B1）：导入责任人 */}
				{step === 2 && (
					<div className="mx-auto max-w-5xl space-y-5">
						<div className="flex flex-wrap items-end justify-between gap-3">
							<div>
								<h2 className="text-lg font-semibold text-zinc-950">导入责任人</h2>
								<p className="mt-1 text-xs text-zinc-500">
									把名单直接粘贴进来即可自动识别；重名同事可附带部门或工号区分。
								</p>
							</div>
							{existingAssignees.length > 0 && (
								<span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/80">
									<Users className="size-3.5" />
									当前表单已有 {existingAssignees.length} 位责任人
								</span>
							)}
						</div>

						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							{/* 左栏：粘贴名单 */}
							<div className="flex flex-col rounded-2xl border border-zinc-200/90 bg-white p-4">
								<div className="mb-2 flex items-center justify-between">
									<span className="text-xs font-semibold text-zinc-900">
										粘贴名单
									</span>
									<div className="flex items-center gap-3 text-xs">
										<button
											type="button"
											onClick={() => setPasteText(SAMPLE_ROSTER)}
											className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-950"
										>
											<Sparkles className="size-3" />
											填入示例
										</button>
										{pasteText && (
											<button
												type="button"
												onClick={() => setPasteText("")}
												className="text-zinc-400 hover:text-zinc-700"
											>
												清空
											</button>
										)}
									</div>
								</div>

								<TextArea
									fullWidth
									rows={11}
									value={pasteText}
									onChange={(e) => setPasteText(e.target.value)}
									placeholder={
										"每行一位：姓名 + 空格 + 部门或工号（可选）\n例如：\n张建国 一车间\n赵敏 安环部\n周明 仓储组"
									}
									className="font-mono text-xs leading-relaxed"
								/>

								<p className="mt-2 text-[11px] text-zinc-400">
									支持从微信群、Excel 直接复制粘贴，自动兼容空格、逗号、Tab
									或括号格式。
								</p>

								{copyableForms.length > 0 && (
									<div className="mt-4 flex items-center gap-2 border-t border-zinc-100 pt-3">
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
											isDisabled={!copySourceId || copyAssignees.isPending}
											onPress={() => void handleCopyFromOtherForm()}
											className="shrink-0 whitespace-nowrap"
										>
											复制名单
										</Button>
									</div>
								)}
							</div>

							{/* 右栏：实时识别结果预览表 */}
							<div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-zinc-50/50">
								<div className="flex items-center justify-between border-b border-zinc-200/80 bg-white px-4 py-3">
									<span className="text-xs font-semibold text-zinc-900">
										识别结果
									</span>
									<div className="flex items-center gap-2 text-xs">
										<span className="font-medium text-emerald-700 tabular-nums">
											{parsedPreview.readyCount} 人可导入
										</span>
										{parsedPreview.duplicateCount > 0 && (
											<span className="text-zinc-400 tabular-nums">
												· {parsedPreview.duplicateCount} 条重复
											</span>
										)}
									</div>
								</div>

								<div className="max-h-[340px] flex-1 overflow-y-auto">
									{parsedPreview.rows.length === 0 ? (
										<div className="flex h-64 flex-col items-center justify-center px-6 text-center">
											<p className="text-xs font-medium text-zinc-500">
												在左侧粘贴名单后，这里会实时校验去重
											</p>
											<p className="mt-1 text-[11px] text-zinc-400">
												也可点左上角「填入示例」快速体验
											</p>
										</div>
									) : (
										<table className="w-full text-left text-xs">
											<thead className="sticky top-0 border-b border-zinc-200/80 bg-zinc-50 text-[11px] text-zinc-500">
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
											<tbody className="divide-y divide-zinc-100 bg-white">
												{parsedPreview.rows.map((row) => (
													<tr
														key={`${row.index}-${row.name}-${row.label}`}
														className={
															row.status === "duplicate"
																? "bg-zinc-50/70 text-zinc-400"
																: "text-zinc-800"
														}
													>
														<td className="px-3 py-2 tabular-nums text-zinc-400">
															{row.index}
														</td>
														<td className="px-3 py-2 font-medium">
															{row.name}
														</td>
														<td className="px-3 py-2 text-zinc-500">
															{row.label || "—"}
														</td>
														<td className="px-3 py-2 text-right whitespace-nowrap">
															{row.status === "ready" ? (
																<span className="text-emerald-600">
																	可导入
																</span>
															) : (
																<span className="text-zinc-400">
																	重复，忽略
																</span>
															)}
														</td>
													</tr>
												))}
											</tbody>
										</table>
									)}
								</div>
							</div>
						</div>
					</div>
				)}

				{/* STEP 3（设计稿 B2）：填报内容 + 手机实时预览 */}
				{step === 3 && (
					<div className="mx-auto max-w-5xl space-y-5">
						<div>
							<h2 className="text-lg font-semibold text-zinc-950">设置填报内容</h2>
							<p className="mt-1 text-xs text-zinc-500">
								所有人共用这一份填报规则，设置完即可发布分享，无需逐个为每人建表单。
							</p>
						</div>

						<div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
							{/* 左栏：收集模式与字段配置 */}
							<div className="space-y-5">
								{/* 怎么收集 */}
								<div className="space-y-2.5">
									<p className="text-xs font-semibold text-zinc-900">怎么收集</p>
									<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<button
											type="button"
											onClick={() => setCollectionMode("self_report")}
											className={cn(
												"rounded-2xl border p-4 text-left transition",
												collectionMode === "self_report"
													? "border-zinc-900 bg-zinc-900/[0.02] ring-1 ring-zinc-900"
													: "border-zinc-200 hover:border-zinc-300",
											)}
										>
											<div className="flex items-center justify-between gap-2">
												<span className="text-sm font-semibold text-zinc-950">
													所有人填同一份表单
												</span>
												<span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
													推荐
												</span>
											</div>
											<p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
												大家打开同一条链接，选自己姓名，在一张整改单里添加多项整改并提交。
											</p>
										</button>

										<button
											type="button"
											onClick={() => setCollectionMode("assigned")}
											className={cn(
												"rounded-2xl border p-4 text-left transition",
												collectionMode === "assigned"
													? "border-zinc-900 bg-zinc-900/[0.02] ring-1 ring-zinc-900"
													: "border-zinc-200 hover:border-zinc-300",
											)}
										>
											<div className="flex items-center justify-between gap-2">
												<span className="text-sm font-semibold text-zinc-950">
													先指派问题
												</span>
											</div>
											<p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
												已掌握问题清单时用：先把问题和原图批量下发给具体的人，对方逐条整改。
											</p>
										</button>
									</div>
								</div>

								{/* 每一项整改要填什么 */}
								<div className="space-y-3 rounded-2xl border border-zinc-200/90 bg-white p-4">
									<p className="text-xs font-semibold text-zinc-900">
										每一项整改要填什么
									</p>
									<div className="divide-y divide-zinc-100 text-xs">
										{[
											{
												num: 1,
												name: "问题描述",
												hint:
													collectionMode === "self_report"
														? "责任人填写现场发现的问题"
														: "由管理员提前下发",
												required: true,
											},
											{
												num: 2,
												name: "问题现场照片",
												hint: "1–6 张 · 整改前",
												required: collectionMode === "self_report",
											},
											{
												num: 3,
												name: "整改后照片",
												hint: "1–6 张 · 整改完成",
												required: true,
											},
											{
												num: 4,
												name: "整改说明",
												hint: "文字补充采取的整改措施",
												required: requireNote,
											},
										].map((field) => (
											<div
												key={field.num}
												className="flex items-center justify-between py-2.5"
											>
												<div className="flex items-center gap-2.5">
													<span className="flex size-5 items-center justify-center rounded-md bg-zinc-100 text-[11px] font-semibold text-zinc-600">
														{field.num}
													</span>
													<div>
														<p className="font-medium text-zinc-900">
															{field.name}
														</p>
														<p className="text-[11px] text-zinc-400">
															{field.hint}
														</p>
													</div>
												</div>
												<span
													className={cn(
														"rounded-full px-2 py-0.5 text-[11px] font-medium",
														field.required
															? "bg-zinc-900 text-white"
															: "bg-zinc-100 text-zinc-500",
													)}
												>
													{field.required ? "必填" : "选填"}
												</span>
											</div>
										))}
									</div>

									<div className="border-t border-zinc-100 pt-3">
										<Switch
											isSelected={requireNote}
											onChange={setRequireNote}
											className="flex w-full items-center justify-between gap-3"
										>
											<div>
												<p className="text-xs font-semibold text-zinc-900">
													整改说明必须填写
												</p>
												<p className="text-[11px] text-zinc-500">
													开启后，每项整改除上传照片外还须填写整改文字说明
												</p>
											</div>
											<Switch.Content>
												<Switch.Control>
													<Switch.Thumb />
												</Switch.Control>
											</Switch.Content>
										</Switch>
									</div>

									{collectionMode === "self_report" && (
										<div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
											<div>
												<p className="text-xs font-semibold text-zinc-900">
													每人最多添加
												</p>
												<p className="text-[11px] text-zinc-500">
													限制每位责任人可提交的整改项总数
												</p>
											</div>
											<div className="inline-flex rounded-xl bg-zinc-100 p-1 text-xs">
												{[
													{ value: 0, label: "不限" },
													{ value: 5, label: "5 项" },
													{ value: 10, label: "10 项" },
												].map((opt) => (
													<button
														key={opt.value}
														type="button"
														onClick={() => setMaxItems(opt.value)}
														className={cn(
															"rounded-lg px-3 py-1 font-medium transition",
															maxItems === opt.value
																? "bg-white text-zinc-950 shadow-2xs"
																: "text-zinc-500 hover:text-zinc-900",
														)}
													>
														{opt.label}
													</button>
												))}
											</div>
										</div>
									)}

									<div className="space-y-1.5 border-t border-zinc-100 pt-3">
										<label
											htmlFor="wizard-notice"
											className="text-xs font-semibold text-zinc-900"
										>
											填写须知（显示在手机表单顶部）
										</label>
										<TextArea
											id="wizard-notice"
											fullWidth
											rows={2}
											value={description}
											onChange={(e) => setDescription(e.target.value)}
											placeholder="例如：请务必拍摄完整清晰照片，避免反光模糊。"
										/>
									</div>
								</div>
							</div>

							{/* 右栏：实时手机预览 */}
							<div className="space-y-2">
								<p className="text-xs font-semibold text-zinc-500">
									责任人手机上看到的
								</p>
								<div className="mx-auto w-full max-w-[320px] rounded-[28px] border-[5px] border-zinc-900 bg-[#f5f5f7] p-3 shadow-sm">
									<div className="mx-auto mb-2.5 h-1 w-14 rounded-full bg-zinc-300" />
									<div className="space-y-2.5 rounded-2xl bg-white p-3.5 shadow-2xs">
										<div className="border-b border-zinc-100 pb-2.5">
											<p className="text-xs font-semibold text-zinc-950">
												{title.trim() || "整改表单标题"}
											</p>
											{description.trim() && (
												<p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-500">
													{description.trim()}
												</p>
											)}
										</div>

										<div className="flex items-center justify-between">
											<span className="text-[11px] font-semibold text-zinc-900">
												整改项 1
											</span>
											<span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] text-zinc-500">
												{collectionMode === "self_report"
													? maxItems > 0
														? `最多 ${maxItems} 项`
														: "可添加多项"
													: "按指派逐条整改"}
											</span>
										</div>

										<div className="space-y-1">
											<p className="text-[11px] font-medium text-zinc-700">
												问题描述 <span className="text-rose-500">*</span>
											</p>
											<div className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[11px] text-zinc-400">
												3 号楼东侧消防栓箱门无法闭合…
											</div>
										</div>

										{collectionMode === "self_report" && (
											<div className="space-y-1">
												<p className="text-[11px] font-medium text-zinc-700">
													问题现场照片{" "}
													<span className="text-rose-500">*</span>{" "}
													<span className="text-zinc-400">(0/6)</span>
												</p>
												<div className="grid grid-cols-3 gap-1.5">
													<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-[10px] text-zinc-400">
														<Camera className="mb-0.5 size-3.5" />
														拍照
													</div>
													<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-[10px] text-zinc-400">
														<ImagePlus className="mb-0.5 size-3.5" />
														相册
													</div>
												</div>
											</div>
										)}

										<div className="space-y-1">
											<p className="text-[11px] font-medium text-zinc-700">
												整改后照片 <span className="text-rose-500">*</span>{" "}
												<span className="text-zinc-400">(0/6)</span>
											</p>
											<div className="grid grid-cols-3 gap-1.5">
												<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-[10px] text-zinc-400">
													<Camera className="mb-0.5 size-3.5" />
													拍照
												</div>
												<div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-[10px] text-zinc-400">
													<ImagePlus className="mb-0.5 size-3.5" />
													相册
												</div>
											</div>
										</div>

										<div className="space-y-1">
											<p className="text-[11px] font-medium text-zinc-700">
												整改说明{" "}
												<span className="text-zinc-400">
													{requireNote ? "（必填）" : "（选填）"}
												</span>
											</p>
											<div className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[11px] text-zinc-400">
												简要说明整改措施…
											</div>
										</div>

										<div className="rounded-xl bg-zinc-900 py-2 text-center text-xs font-medium text-white">
											提交整改
										</div>
									</div>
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
							<h2 className="mt-3 text-lg font-semibold text-zinc-950">
								表单已发布，可以开始收集了
							</h2>
							<p className="mt-1 text-xs text-zinc-500">
								将下面这条通用链接发到微信群，所有责任人打开后选择自己姓名即可提交。
							</p>
						</div>

						<div className="space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-5">
							<div className="flex flex-col items-center gap-3 sm:flex-row">
								<div className="rounded-xl border border-zinc-200 bg-white p-2.5">
									<QRCodeSVG value={shareUrl} size={104} />
								</div>
								<div className="min-w-0 flex-1 space-y-2">
									<p className="text-xs font-semibold text-zinc-900">
										{form.title}
									</p>
									<p className="text-xs text-zinc-500">
										已导入 {existingAssignees.length} 位责任人 ·{" "}
										{form.has_passcode ? "已开启访问口令" : "免口令直接访问"}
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
											onPress={() => void handleCopyShare()}
											className="shrink-0 bg-zinc-900 text-white"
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

							<div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3">
								<a
									href={shareUrl}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950"
								>
									在新窗口体验手机填报页
									<ExternalLink className="size-3.5" />
								</a>
								<Link
									to="/admin/forms/$formId"
									params={{ formId: form.id }}
									className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
								>
									进入表单工作台
									<ArrowRight className="size-3.5" />
								</Link>
							</div>
						</div>
					</div>
				)}
			</div>

			{/* 底部动作栏 */}
			{step < 4 && (
				<footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 bg-white px-5 py-3.5 md:px-8">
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

					<p className="hidden text-xs text-zinc-400 sm:block">
						{step === 2
							? "导入后还可以随时增删责任人"
							: step === 3
								? "发布后立即生成分享链接，配置随时可调整"
								: "先保存为草稿，配置完成后再发布"}
					</p>

					<div className="flex items-center gap-2">
						{step === 1 && (
							<Button
								onPress={() => void handleStep1Next()}
								isDisabled={createForm.isPending || updateForm.isPending}
								className="bg-zinc-900 text-white hover:bg-zinc-800"
							>
								下一步：导入责任人
								<ArrowRight className="size-3.5" />
							</Button>
						)}

						{step === 2 && (
							<Button
								onPress={() => void handleStep2Next()}
								isDisabled={batchPaste.isPending}
								className="bg-zinc-900 text-white hover:bg-zinc-800"
							>
								{parsedPreview.readyCount > 0
									? `导入 ${parsedPreview.readyCount} 人，下一步`
									: existingAssignees.length > 0
										? "下一步：填报内容"
										: "暂不导入，下一步"}
								<ArrowRight className="size-3.5" />
							</Button>
						)}

						{step === 3 && (
							<>
								<Button
									variant="secondary"
									onPress={() => void handleStep3Save(false)}
									isDisabled={updateForm.isPending}
								>
									保存草稿
								</Button>
								<Button
									onPress={() => void handleStep3Save(true)}
									isDisabled={updateForm.isPending}
									className="bg-zinc-900 text-white hover:bg-zinc-800"
								>
									发布并分享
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
