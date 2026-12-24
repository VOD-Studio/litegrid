import type { CollectionMode, FormDTO } from "@entities/form/model/types";
import { getIssueDisplayTitle } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { LogoMark } from "@shared/ui/Logo";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Sheet } from "@shared/ui/Sheet";
import { SwitchRow } from "@shared/ui/SwitchRow";
import { Tip } from "@shared/ui/Tip";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ChevronDown,
	ChevronLeft,
	ImagePlus,
	Minus,
	Plus,
	Smartphone,
	Trash2,
	X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { toast } from "sonner";
import {
	type BatchIssueDraftPayload,
	useAdminAssignees,
	useAdminForms,
	useAdminIssues,
	useBatchPasteAssignees,
	useCopyAssignees,
	useCreateForm,
	useCreateIssuesBatch,
	useDeleteAssignee,
	useUpdateForm,
} from "../api/forms-api";
import { copiesOf, type IssueTarget, IssueTargetPicker, targetLabel } from "./IssueTargetPicker";
import { SharePreview } from "./SharePreview";

interface IssueDraft {
	key: string;
	title: string;
	photos: UploadedPhotoItem[];
	target: IssueTarget;
}

let seq = 0;
const newKey = () => `n${Date.now()}-${seq++}`;

function randomPasscode() {
	const arr = new Uint32Array(1);
	crypto.getRandomValues(arr);
	return String(100000 + (arr[0] % 900000));
}

/**
 * 一页完成的新建 / 继续设置表单：起名后即建草稿并自动保存名称、须知、规则与名单；
 * 问题在本页编辑，发布或存草稿时按 per_item 一次提交。右侧可展开真实填报页的实时预览。
 */
export function FormComposer({
	initialForm,
	parentProjectId,
}: {
	initialForm?: FormDTO;
	parentProjectId?: string;
}) {
	const navigate = useNavigate();
	const [form, setForm] = useState<FormDTO | null>(initialForm ?? null);
	const formId = form?.id ?? "";
	const effectiveParentProjectId = initialForm?.parent_project_id ?? parentProjectId ?? null;

	const [title, setTitle] = useState(initialForm?.title ?? "");
	const [desc, setDesc] = useState(initialForm?.description ?? "");
	const [mode, setMode] = useState<CollectionMode>(initialForm?.collection_mode ?? "assigned");
	const [requireNote, setRequireNote] = useState(
		initialForm?.require_rectification_note ?? false,
	);
	const [maxPhotos, setMaxPhotos] = useState(initialForm?.max_photos_per_field || 6);
	const [maxItems, setMaxItems] = useState(initialForm?.max_items_per_assignee ?? 0);
	// 新表单默认下发后 7 天内完成；自主填报模式提交即整改，不设期限
	const [dueDays, setDueDays] = useState(initialForm?.due_days ?? 7);
	const [passOn, setPassOn] = useState(initialForm ? initialForm.has_passcode : true);
	const [passcode, setPasscode] = useState(() =>
		initialForm?.has_passcode ? "" : randomPasscode(),
	);
	const [preview, setPreview] = useState(() => window.innerWidth >= 1280);
	const [published, setPublished] = useState<FormDTO | null>(null);

	const createForm = useCreateForm();
	const updateForm = useUpdateForm(formId);
	const { data: assignees = [] } = useAdminAssignees(formId);
	const { data: existingIssues = [] } = useAdminIssues(formId, {});
	const batchPaste = useBatchPasteAssignees(formId);
	const copyAssignees = useCopyAssignees(formId);
	const deleteAssignee = useDeleteAssignee(formId);
	const batchIssues = useCreateIssuesBatch(formId);
	const { data: allForms = [] } = useAdminForms("", "");

	const [token, setToken] = useState("");
	const [drafts, setDrafts] = useState<IssueDraft[]>([]);
	const [expanded, setExpanded] = useState<string | null>(null);
	const [issueInput, setIssueInput] = useState("");

	// 起名后自动建草稿（只建一次）；若归属工作则后端自动带入工作成员名单
	const creating = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只由标题触发首次创建
	useEffect(() => {
		if (form || creating.current || !title.trim()) return;
		const t = setTimeout(async () => {
			creating.current = true;
			try {
				const created = await createForm.mutateAsync({
					collection_mode: mode,
					title: title.trim(),
					description: desc.trim(),
					status: "draft",
					require_rectification_note: requireNote,
					max_photos_per_field: maxPhotos,
					max_items_per_assignee: maxItems,
					due_days: mode === "self_report" ? 0 : dueDays,
					passcode: passOn ? passcode : "",
					parent_project_id: effectiveParentProjectId,
					sync_project_members: Boolean(effectiveParentProjectId),
				});
				setForm(created);
				window.history.replaceState(null, "", `/admin/forms/${created.id}/setup`);
			} catch (err) {
				creating.current = false;
				toast.error(err instanceof Error ? err.message : "创建草稿失败");
			}
		}, 600);
		return () => clearTimeout(t);
	}, [title, form]);

	// 之后的基础信息与规则改动防抖自动保存
	const firstSave = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 仅在可编辑字段变化时保存
	useEffect(() => {
		if (!form) return;
		if (firstSave.current) {
			firstSave.current = false;
			return;
		}
		if (!title.trim()) return;
		const t = setTimeout(() => {
			updateForm.mutate(
				{
					title: title.trim(),
					description: desc.trim(),
					collection_mode: mode,
					require_rectification_note: requireNote,
					max_photos_per_field: maxPhotos,
					max_items_per_assignee: maxItems,
					due_days: mode === "self_report" ? 0 : dueDays,
				},
				{ onSuccess: (f) => setForm(f) },
			);
		}, 700);
		return () => clearTimeout(t);
	}, [title, desc, mode, requireNote, maxPhotos, maxItems, dueDays]);

	const savePasscode = (on: boolean, code: string) => {
		setPassOn(on);
		setPasscode(code);
		if (!form) return;
		updateForm.mutate({ passcode: on ? code : "" }, { onSuccess: (f) => setForm(f) });
	};

	const addPeople = async (text: string) => {
		if (!form || !text.trim()) return;
		try {
			const res = await batchPaste.mutateAsync(text);
			setToken("");
			if (res.skipped) toast(`有 ${res.skipped} 位已经在名单里，已跳过`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "添加失败");
		}
	};

	const removePerson = async (id: string, name: string) => {
		try {
			await deleteAssignee.mutateAsync({ id });
		} catch (err) {
			const msg = err instanceof Error ? err.message : "移除失败";
			toast.error(
				msg.includes("问题")
					? `「${name}」名下已有问题，请到表单工作台的责任人里移除`
					: msg,
			);
		}
	};

	const addIssueLines = (lines: string[]) => {
		const rows = lines.map((t) => ({
			key: newKey(),
			title: t,
			photos: [],
			target: { kind: "all" } as IssueTarget,
		}));
		setDrafts((d) => [...d, ...rows]);
		setIssueInput("");
		if (lines.length > 1) toast(`已拆成 ${lines.length} 条`);
		return rows;
	};

	const selfReport = mode === "self_report";
	const readyDrafts = drafts.filter(
		(d) => d.title.trim() || d.photos.some((p) => p.status === "done"),
	);
	const uploading = drafts.some((d) => d.photos.some((p) => p.status === "uploading"));
	const issueCount = existingIssues.length + readyDrafts.length;
	const missing = [
		!title.trim() && "名字",
		!assignees.length && "责任人",
		!selfReport && !issueCount && "问题",
		readyDrafts.some((d) => d.target.kind === "some" && !d.target.ids.length) &&
			"问题的发给对象",
	].filter(Boolean) as string[];
	const saving = createForm.isPending || updateForm.isPending || batchPaste.isPending;

	const flushIssues = async () => {
		if (!readyDrafts.length) return true;
		const issues: BatchIssueDraftPayload[] = readyDrafts.map((d) => {
			const base = {
				...(d.title.trim() ? { title: d.title.trim() } : {}),
				description: "",
				photo_ids: d.photos
					.filter((p) => p.status === "done" && p.mediaId)
					.map((p) => p.mediaId as string),
			};
			if (d.target.kind === "some")
				return { ...base, target_scope: "selected" as const, assignee_ids: d.target.ids };
			return {
				...base,
				target_scope: d.target.kind === "all" ? ("all" as const) : ("unassigned" as const),
			};
		});
		await batchIssues.mutateAsync({
			target_scope: "per_item",
			new_assignee_name: "",
			new_assignee_label: "",
			issues,
		});
		setDrafts([]);
		return true;
	};

	const publish = async () => {
		if (!form || missing.length || uploading) return;
		try {
			await flushIssues();
			const f = await updateForm.mutateAsync({ status: "open" });
			setForm(f);
			setPublished(f);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "发布失败");
		}
	};

	const saveDraft = async () => {
		if (!form) return;
		try {
			await flushIssues();
			toast.success("已存为草稿");
			await navigate({ to: "/admin", search: { tab: "rectifications" } });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存失败");
		}
	};

	const history = useMemo(
		() => allForms.filter((f) => f.id !== formId && f.assignee_count > 0).slice(0, 8),
		[allForms, formId],
	);
	const first = assignees[0];
	const previewIssues = [
		...existingIssues
			.filter((i) => !first || i.assignee_id === first.id || i.assignee_id === null)
			.map((i) => ({
				key: i.id,
				title: getIssueDisplayTitle(i),
				thumbUrl: i.original_photos[0]?.thumb_url,
			})),
		...readyDrafts
			.filter(
				(d) =>
					d.target.kind === "all" ||
					(d.target.kind === "some" && first && d.target.ids.includes(first.id)),
			)
			.map((d) => ({
				key: d.key,
				title: d.title.trim(),
				thumbUrl: d.photos.find((p) => p.status === "done")?.thumbUrl,
			})),
	];
	const locked = !form;

	return (
		<div className="flex h-dvh flex-col bg-paper">
			<header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2 md:px-6">
				{effectiveParentProjectId ? (
					<Link
						to="/admin/projects/$projectId"
						params={{ projectId: effectiveParentProjectId }}
						aria-label="返回所属工作"
						className="flex size-8 items-center justify-center rounded-md border border-line text-muted hover:bg-paper hover:text-foreground"
					>
						<ChevronLeft className="size-[18px]" />
					</Link>
				) : (
					<Link
						to="/admin"
						aria-label="返回工作总览"
						className="flex size-8 items-center justify-center rounded-md border border-line text-muted hover:bg-paper hover:text-foreground"
					>
						<ChevronLeft className="size-[18px]" />
					</Link>
				)}
				<LogoMark size={24} />
				<span className="font-semibold text-foreground">
					{initialForm ? "继续设置整改表单" : "新建整改表单"}
				</span>
				{effectiveParentProjectId && (
					<span className="hidden rounded bg-brand-soft px-2 py-0.5 text-[11.5px] font-medium text-brand sm:inline-block">
						归属工作 · 自动同步工作成员
					</span>
				)}
				<span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
					<span
						className={cn(
							"size-[7px] rounded-full",
							saving ? "animate-pulse bg-brand" : form ? "bg-st-ok" : "bg-st-pend",
						)}
					/>
					{saving ? "正在保存…" : form ? "草稿已自动保存" : "起名后自动保存"}
				</span>
				<span className="flex-1" />
				<span className="hidden text-right text-[12.5px] text-muted md:block">
					{missing.length ? `还差：${missing.join("、")}` : ""}
				</span>
				<button
					type="button"
					onClick={() => setPreview((v) => !v)}
					aria-pressed={preview}
					className={cn(
						"hidden h-8 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors lg:inline-flex",
						preview
							? "border-ink bg-ink text-white"
							: "border-line bg-white text-ink-2 hover:bg-paper",
					)}
				>
					<Smartphone className="size-3.5" />
					预览填报页
				</button>
				{form && (
					<button
						type="button"
						onClick={() => void saveDraft()}
						className="h-8 rounded-md border border-line bg-white px-3 text-[13px] font-medium text-ink-2 hover:bg-paper"
					>
						存为草稿
					</button>
				)}
				<button
					type="button"
					onClick={() => void publish()}
					disabled={!form || missing.length > 0 || uploading || batchIssues.isPending}
					className="h-8 rounded-md bg-brand px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-deep disabled:bg-mist-2 disabled:text-[#8792a2]"
				>
					{batchIssues.isPending || (updateForm.isPending && !saving)
						? "发布中…"
						: "发布"}
				</button>
			</header>

			<div className="flex min-h-0 flex-1 overflow-hidden bg-white">
				<ScrollArea className="flex-1" viewportClassName="p-0" aria-label="表单编辑区">
					<div className="mx-auto max-w-[680px] px-4 pt-8 pb-24 sm:px-6 md:px-10">
						<input
							value={title}
							onChange={(e) => setTitle(e.target.value)}
							placeholder="给这次整改起个名字"
							aria-label="表单名称"
							// biome-ignore lint/a11y/noAutofocus: 新建时直接开始输入名称
							autoFocus={!initialForm}
							className="w-full bg-transparent py-1 font-display text-[32px] font-semibold outline-none placeholder:text-[#b8c0cc]"
						/>
						<textarea
							value={desc}
							onChange={(e) => setDesc(e.target.value)}
							rows={2}
							placeholder="填写须知（选填）：会显示在责任人页面顶部，比如截止时间、拍照要求"
							aria-label="填写须知"
							className="mt-3 block w-full resize-none rounded-xl bg-paper-2 px-3.5 py-2.5 leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>

						<Block
							title="收集方式"
							tip={
								<>
									<b className="font-medium text-white">我来指派问题</b>
									：你列好问题并指派，责任人逐项整改、拍照回传。
									<br />
									<b className="font-medium text-white">责任人自己上报</b>
									：责任人自己发现问题、拍照上报并整改，适合巡检和随手拍。
								</>
							}
						>
							<Segmented
								ariaLabel="收集方式"
								value={mode}
								onChange={setMode}
								options={[
									{ value: "assigned", label: "我来指派问题" },
									{ value: "self_report", label: "责任人自己上报" },
								]}
							/>
						</Block>

						<Block
							title="责任人"
							count={assignees.length || undefined}
							tip="打开链接的人会在这份名单里选择自己。输入「姓名 部门」回车添加，或从 Excel 复制整列粘贴；退格删掉最后一位。"
							extra={
								history.length > 0 && !locked ? (
									<MenuTrigger>
										<AriaButton className="inline-flex h-[30px] items-center gap-1 rounded-lg px-2.5 text-[13px] text-ink-2 outline-none hover:bg-paper-2">
											复用以前的名单
											<ChevronDown className="size-3" />
										</AriaButton>
										<Popover
											placement="bottom end"
											offset={6}
											className="lg-popover w-[300px]"
										>
											<Menu
												aria-label="复用名单"
												className="outline-none"
												onAction={async (id) => {
													try {
														const res = await copyAssignees.mutateAsync(
															String(id),
														);
														toast.success(
															`已复用 ${res.created.length} 位${res.skipped ? `，跳过 ${res.skipped} 位重复` : ""}`,
														);
													} catch (err) {
														toast.error(
															err instanceof Error
																? err.message
																: "复用失败",
														);
													}
												}}
											>
												{history.map((f) => (
													<MenuItem
														key={f.id}
														id={f.id}
														className="lg-menu-item h-auto min-h-11 py-1.5"
													>
														<span className="min-w-0 flex-1 truncate">
															{f.title}
														</span>
														<span className="num text-[12.5px] text-muted">
															{f.assignee_count} 人
														</span>
													</MenuItem>
												))}
											</Menu>
										</Popover>
									</MenuTrigger>
								) : null
							}
						>
							<div
								className={cn(
									"flex min-h-[52px] flex-wrap items-center gap-1.5 rounded-xl bg-paper-2 p-2 transition focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]",
									locked && "opacity-50",
								)}
							>
								{assignees.map((a) => (
									<span
										key={a.id}
										className="lg-pop inline-flex h-8 items-center gap-1.5 rounded-full bg-white pr-1 pl-1 text-[13.5px] shadow-[var(--shadow-soft)]"
									>
										<span className="font-num flex size-6 items-center justify-center rounded-full bg-mist text-[11px] font-semibold">
											{a.name.slice(0, 1)}
										</span>
										<b className="font-medium">{a.name}</b>
										{a.label && (
											<span className="text-xs text-muted">{a.label}</span>
										)}
										<button
											type="button"
											onClick={() => void removePerson(a.id, a.name)}
											aria-label={`移除 ${a.name}`}
											className="flex size-[22px] items-center justify-center rounded-full text-muted hover:bg-mist-2"
										>
											<X className="size-3" />
										</button>
									</span>
								))}
								<input
									value={token}
									disabled={locked}
									onChange={(e) => setToken(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Enter" && !e.nativeEvent.isComposing) {
											e.preventDefault();
											void addPeople(token);
										} else if (
											e.key === "Backspace" &&
											!token &&
											assignees.length
										) {
											const last = assignees[assignees.length - 1];
											void removePerson(last.id, last.name);
										}
									}}
									onPaste={(e) => {
										const text = e.clipboardData.getData("text");
										if (text.includes("\n")) {
											e.preventDefault();
											void addPeople(text);
										}
									}}
									placeholder={
										locked
											? "先在上面起个名字"
											: assignees.length
												? "继续输入姓名 部门，回车添加"
												: "输入「姓名 部门」回车添加，或从 Excel 直接粘贴整列"
									}
									aria-label="添加责任人"
									className="h-8 min-w-[220px] flex-1 bg-transparent px-1.5 outline-none placeholder:text-[#8792a2]"
								/>
							</div>
						</Block>

						{!selfReport && (
							<Block
								title="问题"
								count={issueCount || undefined}
								tip="默认发给所有责任人，点每行右侧可以改成具体某几个人或先不指派。发布后也能在工作台继续添加。"
							>
								<div className={cn(locked && "pointer-events-none opacity-50")}>
									{existingIssues.map((iss) => (
										<div
											key={iss.id}
											className="flex h-[52px] items-center gap-3 rounded-xl px-1.5"
										>
											<span className="flex size-[42px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-paper-2">
												{iss.original_photos[0] && (
													<img
														src={iss.original_photos[0].thumb_url}
														alt=""
														className="size-full object-cover"
													/>
												)}
											</span>
											<span className="min-w-0 flex-1 truncate">
												{getIssueDisplayTitle(iss)}
											</span>
											<span className="text-[13px] text-muted">
												{iss.assignee_name || "待认领"}
											</span>
										</div>
									))}
									{drafts.map((d) => {
										const isOpen = expanded === d.key;
										const done = d.photos.filter((p) => p.status === "done");
										return (
											<div
												key={d.key}
												className="lg-rise group rounded-xl px-1.5 py-1.5 hover:bg-paper"
											>
												<div className="flex items-center gap-3">
													<button
														type="button"
														onClick={() =>
															setExpanded(isOpen ? null : d.key)
														}
														aria-label="现场照片"
														aria-expanded={isOpen}
														className="flex size-[42px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-paper-2 text-[#8792a2] hover:bg-brand-soft hover:text-brand"
													>
														{done[0] ? (
															<img
																src={done[0].thumbUrl}
																alt=""
																className="size-full object-cover"
															/>
														) : (
															<ImagePlus className="size-[18px]" />
														)}
													</button>
													<input
														value={d.title}
														onChange={(e) =>
															setDrafts((ds) =>
																ds.map((x) =>
																	x.key === d.key
																		? {
																				...x,
																				title: e.target
																					.value,
																			}
																		: x,
																),
															)
														}
														placeholder="（仅照片）"
														aria-label="问题标题"
														className="h-8 min-w-0 flex-1 bg-transparent text-[14.5px] outline-none"
													/>
													<IssueTargetPicker
														value={d.target}
														onChange={(target) =>
															setDrafts((ds) =>
																ds.map((x) =>
																	x.key === d.key
																		? { ...x, target }
																		: x,
																),
															)
														}
														assignees={assignees}
														label="这条发给谁"
														fixedWidth
													/>
													<button
														type="button"
														onClick={() =>
															setDrafts((ds) =>
																ds.filter((x) => x.key !== d.key),
															)
														}
														aria-label="删除这一条"
														className="flex size-[30px] items-center justify-center rounded-lg text-muted opacity-0 group-hover:opacity-100 hover:bg-mist focus-visible:opacity-100"
													>
														<Trash2 className="size-[15px]" />
													</button>
												</div>
												<div className="lg-collapse" data-open={isOpen}>
													<div className="p-0.5">
														<div className="mt-2 pl-[54px]">
															<MobilePhotoUploader
																uploadUrl={`/api/v1/admin/forms/${formId}/media`}
																value={d.photos}
																onChange={(photos) =>
																	setDrafts((ds) =>
																		ds.map((x) =>
																			x.key === d.key
																				? { ...x, photos }
																				: x,
																		),
																	)
																}
																compact
															/>
														</div>
													</div>
												</div>
											</div>
										);
									})}
									<div className="mt-1 flex h-[52px] items-center gap-2.5 rounded-xl bg-paper-2 pr-2 pl-3 focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]">
										<input
											value={issueInput}
											onChange={(e) => setIssueInput(e.target.value)}
											onKeyDown={(e) => {
												if (
													e.key === "Enter" &&
													!e.nativeEvent.isComposing &&
													issueInput.trim()
												) {
													e.preventDefault();
													addIssueLines([issueInput.trim()]);
												}
											}}
											onPaste={(e) => {
												const lines = e.clipboardData
													.getData("text")
													.split(/\r?\n/)
													.map((l) => l.trim())
													.filter(Boolean);
												if (lines.length > 1) {
													e.preventDefault();
													addIssueLines(lines);
												}
											}}
											placeholder="写一个问题，按回车添加；粘贴多行会拆成多条"
											aria-label="新问题"
											className="h-full min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-[#8792a2]"
										/>
										<button
											type="button"
											onClick={() => {
												const [row] = addIssueLines([issueInput.trim()]);
												setExpanded(row.key);
											}}
											className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-2 hover:bg-mist"
										>
											<ImagePlus className="size-4" />
											先拍照
										</button>
									</div>
									{readyDrafts.length > 0 && (
										<p className="mt-2 text-[12.5px] text-muted">
											新增 <span className="num">{readyDrafts.length}</span>{" "}
											个问题，发布时共生成{" "}
											<span className="num">
												{readyDrafts.reduce(
													(n, d) =>
														n + copiesOf(d.target, assignees.length),
													0,
												)}
											</span>{" "}
											条（
											{readyDrafts
												.map((d) => targetLabel(d.target, assignees))
												.slice(0, 2)
												.join("、")}
											{readyDrafts.length > 2 ? " 等" : ""}）
										</p>
									)}
								</div>
							</Block>
						)}

						<Block title="填报规则">
							<div className="divide-y divide-mist">
								{selfReport && (
									<Rule title="每人最多上报" hint="0 表示不限">
										<Stepper
											value={maxItems}
											min={0}
											max={99}
											onChange={setMaxItems}
											unit="个"
										/>
									</Rule>
								)}
								<div className="py-3.5">
									<SwitchRow
										title="访问口令"
										description={
											passOn
												? `${passcode || "已设置"} · 打开链接时需要输入`
												: "任何人拿到链接即可填写"
										}
										isSelected={passOn}
										onChange={(on) =>
											savePasscode(on, on ? passcode || randomPasscode() : "")
										}
									/>
									{passOn && (
										<button
											type="button"
											onClick={() => savePasscode(true, randomPasscode())}
											className="mt-1 text-[13px] font-medium text-brand hover:text-brand-deep"
										>
											换一个口令
										</button>
									)}
								</div>
								<div className="py-3.5">
									<SwitchRow
										title="整改说明必填"
										description="关闭时只需上传整改照片"
										isSelected={requireNote}
										onChange={setRequireNote}
									/>
								</div>
								{!selfReport && (
									<Rule
										title="整改期限"
										hint="下发后多少天内完成，0 表示不设期限"
									>
										<Stepper
											value={dueDays}
											min={0}
											max={60}
											onChange={setDueDays}
											unit="天"
										/>
									</Rule>
								)}
								<Rule title="每项最多照片" hint="每个问题最多上传几张整改照片">
									<Stepper
										value={maxPhotos}
										min={1}
										max={9}
										onChange={setMaxPhotos}
										unit="张"
									/>
								</Rule>
							</div>
						</Block>
					</div>
				</ScrollArea>

				<aside
					aria-label="填报页预览"
					className={cn(
						"hidden shrink-0 overflow-hidden bg-paper-2 transition-[width] duration-500 lg:flex lg:flex-col",
						preview ? "w-[440px]" : "w-0",
					)}
					style={{ transitionTimingFunction: "cubic-bezier(0.2,1.05,0.25,1)" }}
				>
					<ScrollArea
						className="w-[440px] flex-1"
						fadeColor="var(--color-paper-2)"
						viewportClassName="px-14 pt-5 pb-6"
						aria-label="填报页预览内容"
					>
						<SharePreview
							title={title}
							description={desc}
							selfReport={selfReport}
							person={first ? { name: first.name, label: first.label } : undefined}
							issues={selfReport ? [] : previewIssues}
						/>
					</ScrollArea>
				</aside>
			</div>

			<Sheet
				open={Boolean(published)}
				onClose={() => setPublished(null)}
				ariaLabel="已发布"
				side="center"
			>
				{published && (
					<PublishedPanel
						form={published}
						passcode={passOn ? passcode : ""}
						people={assignees.length}
						onEnter={() =>
							void navigate({
								to: "/admin/forms/$formId",
								params: { formId: published.id },
							})
						}
					/>
				)}
			</Sheet>
		</div>
	);
}

function Block({
	title,
	count,
	tip,
	extra,
	children,
}: {
	title: string;
	count?: number;
	tip?: React.ReactNode;
	extra?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<section className="mt-9">
			<div className="mb-3 flex items-center gap-1.5">
				<h2 className="text-[14.5px] font-semibold">{title}</h2>
				<span className="num min-w-[3ch] text-muted">{count ?? ""}</span>
				{tip && <Tip>{tip}</Tip>}
				<span className="flex-1" />
				{extra}
			</div>
			{children}
		</section>
	);
}

function Rule({
	title,
	hint,
	children,
}: {
	title: string;
	hint: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex items-center gap-4 py-3.5">
			<div className="flex-1">
				<div className="text-sm font-medium">{title}</div>
				<div className="mt-0.5 text-xs text-muted">{hint}</div>
			</div>
			{children}
		</div>
	);
}

function Stepper({
	value,
	min,
	max,
	onChange,
	unit,
}: {
	value: number;
	min: number;
	max: number;
	onChange: (n: number) => void;
	unit: string;
}) {
	return (
		<span className="inline-flex items-center gap-2">
			<span className="inline-flex h-[34px] items-center rounded-[10px] bg-paper-2">
				<button
					type="button"
					aria-label="减少"
					disabled={value <= min}
					onClick={() => onChange(Math.max(min, value - 1))}
					className="flex size-[34px] items-center justify-center rounded-[9px] text-ink-2 hover:bg-mist disabled:opacity-40"
				>
					<Minus className="size-3.5" />
				</button>
				<span className="num w-10 text-center text-base">{value}</span>
				<button
					type="button"
					aria-label="增加"
					disabled={value >= max}
					onClick={() => onChange(Math.min(max, value + 1))}
					className="flex size-[34px] items-center justify-center rounded-[9px] text-ink-2 hover:bg-mist disabled:opacity-40"
				>
					<Plus className="size-3.5" />
				</button>
			</span>
			<span className="w-4 text-muted">{unit}</span>
		</span>
	);
}

function PublishedPanel({
	form,
	passcode,
	people,
	onEnter,
}: {
	form: FormDTO;
	passcode: string;
	people: number;
	onEnter: () => void;
}) {
	const url = `${window.location.origin}/f/${form.share_token}`;
	const [copied, setCopied] = useState(false);
	const copy = async () => {
		const text = `${form.title}\n${url}${passcode ? `\n访问口令：${passcode}` : ""}`;
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			toast.success("已复制，可以直接发到群里");
			setTimeout(() => setCopied(false), 1800);
		} catch {
			toast.error("复制失败，请手动复制链接");
		}
	};
	return (
		<div>
			<svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
				<circle cx="26" cy="26" r="26" fill="var(--st-ok)" />
				<path
					d="M16 26.5l7 7 13-14"
					fill="none"
					stroke="#fff"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeDasharray="30"
					strokeDashoffset="30"
					style={{ animation: "lg-draw 0.5s 0.25s cubic-bezier(0.3,0.7,0.3,1) forwards" }}
				/>
			</svg>
			<h2 className="mt-3.5 font-display text-[23px] font-semibold">已发布，开始收集</h2>
			<p className="mt-1.5 leading-relaxed text-muted">
				把链接发给 <span className="num">{people}</span>{" "}
				位责任人，不用注册，打开选名字就能填。
			</p>
			<div className="mt-5 flex items-center gap-[18px]">
				<span className="shrink-0 rounded-[14px] bg-white p-2.5 shadow-[var(--shadow-soft)]">
					<QRCodeSVG value={url} size={108} fgColor="#0f1b2d" />
				</span>
				<div className="min-w-0">
					<div className="font-mono text-[13px] break-all text-ink-2">{url}</div>
					{passcode && (
						<div className="mt-2 text-[13px] text-muted">
							口令{" "}
							<b className="font-mono text-[15px] tracking-[0.12em] text-foreground">
								{passcode}
							</b>
						</div>
					)}
				</div>
			</div>
			<div className="mt-6 flex gap-2.5">
				<button
					type="button"
					onClick={() => void copy()}
					className="h-11 flex-1 rounded-[10px] bg-brand font-medium text-white hover:bg-brand-deep"
				>
					{copied ? "已复制" : "复制分享文案"}
				</button>
				<button
					type="button"
					onClick={onEnter}
					className="h-11 flex-1 rounded-[10px] bg-paper-2 font-medium text-ink-2 hover:bg-mist"
				>
					进入表单工作台
				</button>
			</div>
		</div>
	);
}
