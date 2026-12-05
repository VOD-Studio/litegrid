import type { IssueDTO, IssueStatus } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { Button, Input, SearchField, Spinner, TextArea } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatRelativeTime } from "@shared/lib/date";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import {
	AlertTriangle,
	ArrowLeft,
	Check,
	ChevronRight,
	KeyRound,
	Lock,
	Plus,
	Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useCreateSelfReportSubmissions,
	usePublicAssigneeIssues,
	usePublicAssignees,
	usePublicFormMeta,
	useSubmitRectifications,
	useUnlockPublicForm,
} from "../api/public-api";

export interface PublicRectifyExperienceProps {
	token: string;
	/** 可选单人直达参数（来自 A4 单人直达链接 ?a=） */
	initialAssigneeId?: string;
}

interface EditorItemDraft {
	localKey: string;
	/** 仅修改已有记录（被驳回或已指派）时存在 */
	issueId?: string;
	rejectedReason?: string;
	description: string;
	originalPhotos: UploadedPhotoItem[];
	rectificationPhotos: UploadedPhotoItem[];
	note: string;
	/** assigned 模式下问题描述与原图只读 */
	readonlyOriginal?: boolean;
}

type MobileScreen = "list" | "editor" | "success";

function createEmptyDraft(): EditorItemDraft {
	return {
		localKey: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		description: "",
		originalPhotos: [],
		rectificationPhotos: [],
		note: "",
	};
}

function issueToDraft(iss: IssueDTO, readonlyOriginal: boolean): EditorItemDraft {
	return {
		localKey: iss.id,
		issueId: iss.id,
		rejectedReason: iss.status === "rejected" ? iss.rectification?.rejected_reason : undefined,
		description: iss.description,
		originalPhotos: iss.original_photos.map((p) => ({
			localId: p.media_id,
			mediaId: p.media_id,
			thumbUrl: p.thumb_url,
			fullUrl: p.full_url,
			status: "done",
			progress: 100,
		})),
		rectificationPhotos: (iss.rectification?.photos ?? []).map((p) => ({
			localId: p.media_id,
			mediaId: p.media_id,
			thumbUrl: p.thumb_url,
			fullUrl: p.full_url,
			status: "done",
			progress: 100,
		})),
		note: iss.rectification?.note ?? "",
		readonlyOriginal,
	};
}

/**
 * 移动端免登录整改填报主体验（严格对齐设计稿 C1–C5）：
 * C1 输入口令 -> C2 你是哪一位 -> C3 我的提交 -> C4 新增/修改多条整改单 -> C5 提交成功。
 * 同时兼容「所有人填同一份表单（self_report）」与「先指派问题（assigned）」两种模式。
 */
export function PublicRectifyExperience({
	token,
	initialAssigneeId,
}: PublicRectifyExperienceProps) {
	const storageKey = `litegrid:assignee:${token}`;
	const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | null>(() => {
		if (initialAssigneeId) return initialAssigneeId;
		try {
			return window.localStorage.getItem(storageKey);
		} catch {
			return null;
		}
	});

	const [passcodeInput, setPasscodeInput] = useState("");
	const [nameSearch, setNameSearch] = useState("");
	const [listFilter, setListFilter] = useState<"all" | IssueStatus>("all");
	const [screen, setScreen] = useState<MobileScreen>("list");
	const [editorMode, setEditorMode] = useState<"create" | "edit">("create");
	const [drafts, setDrafts] = useState<EditorItemDraft[]>([createEmptyDraft()]);
	const [submittedSnapshot, setSubmittedSnapshot] = useState<IssueDTO[]>([]);
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number;
	} | null>(null);

	const metaQuery = usePublicFormMeta(token);
	const unlock = useUnlockPublicForm(token);
	const meta = metaQuery.data;
	const canLoadContent = Boolean(meta?.unlocked);

	const assigneesQuery = usePublicAssignees(token, canLoadContent);
	const issuesQuery = usePublicAssigneeIssues(token, selectedAssigneeId, canLoadContent);

	const createSubmissions = useCreateSelfReportSubmissions(token, selectedAssigneeId ?? "");
	const submitRectifications = useSubmitRectifications(token, selectedAssigneeId ?? "");

	useEffect(() => {
		if (!initialAssigneeId) return;
		setSelectedAssigneeId(initialAssigneeId);
		try {
			window.localStorage.setItem(storageKey, initialAssigneeId);
		} catch {
			// ignore storage failure
		}
	}, [initialAssigneeId, storageKey]);

	const assignees = assigneesQuery.data ?? [];
	const filteredAssignees = useMemo(() => {
		const q = nameSearch.trim().toLowerCase();
		if (!q) return assignees;
		return assignees.filter(
			(ap) =>
				ap.assignee.name.toLowerCase().includes(q) ||
				ap.assignee.label.toLowerCase().includes(q),
		);
	}, [assignees, nameSearch]);

	const selectAssignee = (id: string) => {
		setSelectedAssigneeId(id);
		setScreen("list");
		setListFilter("all");
		try {
			window.localStorage.setItem(storageKey, id);
		} catch {
			// ignore
		}
	};

	const clearAssignee = () => {
		setSelectedAssigneeId(null);
		setScreen("list");
		try {
			window.localStorage.removeItem(storageKey);
		} catch {
			// ignore
		}
	};

	const isSelfReport = (meta?.collection_mode ?? "self_report") === "self_report";
	const maxPhotos = meta?.max_photos_per_field ?? 6;
	const maxItems = meta?.max_items_per_assignee ?? 0;
	const isClosed = meta?.status === "closed";

	const myIssues = issuesQuery.data?.issues ?? [];
	const remainingQuota =
		maxItems > 0 ? Math.max(0, maxItems - myIssues.length) : Number.POSITIVE_INFINITY;

	const filteredMyIssues = useMemo(() => {
		if (listFilter === "all") return myIssues;
		return myIssues.filter((i) => i.status === listFilter);
	}, [myIssues, listFilter]);

	// 计算 C4 每项完整度
	const draftValidations = useMemo(() => {
		return drafts.map((d) => {
			const missing: string[] = [];
			const uploading =
				d.originalPhotos.some((p) => p.status === "uploading") ||
				d.rectificationPhotos.some((p) => p.status === "uploading");
			const hasUploadError =
				d.originalPhotos.some((p) => p.status === "error") ||
				d.rectificationPhotos.some((p) => p.status === "error");

			if (!d.readonlyOriginal && !d.description.trim()) {
				missing.push("问题描述");
			}
			const doneOrigCount = d.originalPhotos.filter(
				(p) => p.status === "done" && Boolean(p.mediaId),
			).length;
			if (!d.readonlyOriginal && doneOrigCount === 0) {
				missing.push("现场照片");
			}
			const doneRecCount = d.rectificationPhotos.filter(
				(p) => p.status === "done" && Boolean(p.mediaId),
			).length;
			if (doneRecCount === 0) {
				missing.push("整改后照片");
			}
			if (meta?.require_rectification_note && !d.note.trim()) {
				missing.push("整改说明");
			}

			return {
				missing,
				uploading,
				hasUploadError,
				valid: missing.length === 0 && !uploading && !hasUploadError,
			};
		});
	}, [drafts, meta?.require_rectification_note]);

	const allDraftsValid = drafts.length > 0 && draftValidations.every((v) => v.valid);
	const anyUploading = draftValidations.some((v) => v.uploading);
	const firstInvalidIdx = draftValidations.findIndex((v) => !v.valid);

	const openCreateEditor = () => {
		if (isClosed) return;
		if (maxItems > 0 && remainingQuota <= 0) {
			toast.error(`每位责任人最多可提交 ${maxItems} 项整改`);
			return;
		}
		setEditorMode("create");
		setDrafts([createEmptyDraft()]);
		setScreen("editor");
	};

	const openEditEditor = (iss: IssueDTO) => {
		if (isClosed) return;
		setEditorMode("edit");
		setDrafts([issueToDraft(iss, !isSelfReport)]);
		setScreen("editor");
	};

	const updateDraft = (localKey: string, updater: (prev: EditorItemDraft) => EditorItemDraft) => {
		setDrafts((prev) => prev.map((d) => (d.localKey === localKey ? updater(d) : d)));
	};

	const handleSubmitEditor = async () => {
		if (!allDraftsValid || !selectedAssigneeId) return;
		try {
			if (editorMode === "create") {
				const payload = drafts.map((d) => ({
					description: d.description.trim(),
					original_photo_ids: d.originalPhotos
						.filter((p) => p.status === "done" && p.mediaId)
						.map((p) => p.mediaId as string),
					rectification_photo_ids: d.rectificationPhotos
						.filter((p) => p.status === "done" && p.mediaId)
						.map((p) => p.mediaId as string),
					note: d.note.trim(),
				}));
				const res = await createSubmissions.mutateAsync(payload);
				setSubmittedSnapshot(res.issues);
				setScreen("success");
			} else {
				const payload = drafts
					.filter((d) => Boolean(d.issueId))
					.map((d) => ({
						issue_id: d.issueId as string,
						...(d.readonlyOriginal
							? {}
							: {
									description: d.description.trim(),
									original_photo_ids: d.originalPhotos
										.filter((p) => p.status === "done" && p.mediaId)
										.map((p) => p.mediaId as string),
								}),
						note: d.note.trim(),
						photo_ids: d.rectificationPhotos
							.filter((p) => p.status === "done" && p.mediaId)
							.map((p) => p.mediaId as string),
					}));
				const res = await submitRectifications.mutateAsync(payload);
				setSubmittedSnapshot(res.issues);
				setScreen("success");
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交失败，请重试");
		}
	};

	const handleUnlock = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!passcodeInput.trim()) return;
		try {
			await unlock.mutateAsync(passcodeInput.trim());
			setPasscodeInput("");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "访问口令不正确");
		}
	};

	// 加载中 / 失效态
	if (metaQuery.isLoading) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f4f6] text-xs text-zinc-500">
				<Spinner size="sm" className="mr-2" />
				正在加载表单…
			</div>
		);
	}

	if (metaQuery.isError || !meta) {
		return (
			<div className="flex min-h-dvh flex-col items-center justify-center bg-[#f4f4f6] px-6 text-center">
				<div className="flex size-12 items-center justify-center rounded-2xl bg-zinc-200/80 text-zinc-500">
					<Lock className="size-5" />
				</div>
				<h1 className="mt-4 text-base font-semibold text-zinc-900">分享链接无效或已重置</h1>
				<p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500">
					请联系表单管理员获取最新分享链接或二维码。
				</p>
			</div>
		);
	}

	// ============================================================
	// C1：输入访问口令
	// ============================================================
	if (!meta.unlocked) {
		return (
			<div className="flex min-h-dvh flex-col items-center justify-center bg-[#f4f4f6] px-5 py-8">
				<div className="w-full max-w-sm rounded-3xl border border-zinc-200/80 bg-white p-6 shadow-xs">
					<p className="text-[11px] font-medium tracking-wide text-zinc-400">整改填报</p>
					<h1 className="mt-1.5 text-lg font-semibold tracking-tight text-zinc-950">
						{meta.title}
					</h1>
					{meta.description && (
						<p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
							{meta.description}
						</p>
					)}

					<form onSubmit={(e) => void handleUnlock(e)} className="mt-6 space-y-4">
						<div className="space-y-1.5">
							<label
								htmlFor="public-passcode"
								className="flex items-center gap-1.5 text-xs font-medium text-zinc-700"
							>
								<KeyRound className="size-3.5 text-zinc-400" />
								访问口令
							</label>
							<Input
								id="public-passcode"
								fullWidth
								autoFocus
								value={passcodeInput}
								onChange={(e) => setPasscodeInput(e.target.value)}
								placeholder="输入管理员提供的口令"
								className="h-11 text-center font-mono text-base tracking-[0.25em]"
							/>
						</div>

						<Button
							type="submit"
							fullWidth
							isDisabled={!passcodeInput.trim() || unlock.isPending}
							className="h-11 rounded-xl bg-zinc-900 text-sm font-medium text-white hover:bg-zinc-800"
						>
							{unlock.isPending ? "验证中…" : "进入"}
						</Button>
					</form>
				</div>
				<p className="mt-5 text-[11px] text-zinc-400">这份表单由管理员分享，无需注册登录</p>
			</div>
		);
	}

	// ============================================================
	// C2：你是哪一位？
	// ============================================================
	if (!selectedAssigneeId) {
		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<div className="mx-auto max-w-md px-4 pt-6 pb-10">
					<p className="text-xs font-medium text-zinc-500">{meta.title}</p>
					<h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950">
						你是哪一位？
					</h1>
					<p className="mt-1 text-xs leading-relaxed text-zinc-500">
						选择自己的姓名，只会看到你自己提交的整改。
					</p>

					<div className="mt-4">
						<SearchField
							aria-label="搜索姓名或部门"
							value={nameSearch}
							onChange={setNameSearch}
						>
							<SearchField.Group className="h-10 rounded-xl border border-zinc-200 bg-white shadow-none">
								<SearchField.SearchIcon />
								<SearchField.Input
									placeholder="搜索姓名或部门…"
									className="text-sm"
								/>
								<SearchField.ClearButton />
							</SearchField.Group>
						</SearchField>
					</div>

					<div className="mt-4 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
						{assigneesQuery.isLoading ? (
							<div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
								<Spinner size="sm" />
								加载名单中…
							</div>
						) : filteredAssignees.length === 0 ? (
							<p className="py-12 text-center text-xs text-zinc-400">
								{nameSearch ? "没有找到匹配的姓名" : "管理员暂未导入责任人名单"}
							</p>
						) : (
							<div className="divide-y divide-zinc-100">
								{filteredAssignees.map((ap) => {
									const submittedCount =
										ap.progress.rectified + ap.progress.rejected;
									return (
										<button
											key={ap.assignee.id}
											type="button"
											onClick={() => selectAssignee(ap.assignee.id)}
											className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition active:bg-zinc-50"
										>
											<div className="flex min-w-0 items-center gap-3">
												<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-800">
													{ap.assignee.name.slice(0, 1)}
												</span>
												<div className="min-w-0">
													<p className="truncate text-sm font-semibold text-zinc-950">
														{ap.assignee.name}
													</p>
													{ap.assignee.label && (
														<p className="truncate text-xs text-zinc-400">
															{ap.assignee.label}
														</p>
													)}
												</div>
											</div>

											<div className="flex shrink-0 items-center gap-1.5">
												{ap.progress.rejected > 0 ? (
													<span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600">
														{ap.progress.rejected} 项被驳回
													</span>
												) : isSelfReport ? (
													<span
														className={cn(
															"text-xs",
															submittedCount > 0
																? "font-medium text-emerald-700"
																: "text-zinc-400",
														)}
													>
														{submittedCount > 0
															? `已提交 ${submittedCount} 项`
															: "还没提交"}
													</span>
												) : (
													<span className="text-xs text-zinc-500 tabular-nums">
														{ap.progress.rectified}/{ap.progress.total}
													</span>
												)}
												<ChevronRight className="size-4 text-zinc-300" />
											</div>
										</button>
									);
								})}
							</div>
						)}
					</div>
				</div>
			</div>
		);
	}

	const assignee = issuesQuery.data?.assignee;
	const uploadUrl = `/api/v1/public/forms/${token}/media`;

	// ============================================================
	// C5：提交成功
	// ============================================================
	if (screen === "success") {
		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<div className="mx-auto flex min-h-dvh max-w-md flex-col justify-between px-4 py-8">
					<div className="space-y-6 pt-6">
						<div className="text-center">
							<div className="mx-auto flex size-14 items-center justify-center rounded-full bg-zinc-900 text-white shadow-xs">
								<Check className="size-7 stroke-[2.5]" />
							</div>
							<h1 className="mt-4 text-xl font-semibold tracking-tight text-zinc-950">
								已提交 {submittedSnapshot.length} 项整改
							</h1>
							<p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
								{assignee?.name}
								，你的整改记录已同步给管理员；如需补充或修改可随时返回操作。
							</p>
						</div>

						<div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
							<div className="border-b border-zinc-100 px-4 py-2.5 text-xs font-semibold text-zinc-500">
								本次提交
							</div>
							<div className="divide-y divide-zinc-100">
								{submittedSnapshot.map((iss, idx) => (
									<div key={iss.id} className="px-4 py-3">
										<p className="text-xs font-medium text-zinc-950">
											{idx + 1}. {iss.description}
										</p>
										<p className="mt-1 text-[11px] text-zinc-400">
											整改前 {iss.original_photos.length} 张 · 整改后{" "}
											{iss.rectification?.photos.length ?? 0} 张 ·{" "}
											<span className="font-medium text-emerald-700">
												已提交
											</span>
										</p>
									</div>
								))}
							</div>
						</div>
					</div>

					<div className="safe-bottom space-y-2.5 pt-6">
						{isSelfReport && !isClosed && remainingQuota > 0 && (
							<Button
								fullWidth
								onPress={openCreateEditor}
								className="h-11 rounded-xl bg-zinc-900 text-sm font-medium text-white hover:bg-zinc-800"
							>
								<Plus className="size-4" />
								继续添加整改
							</Button>
						)}
						<Button
							fullWidth
							variant="secondary"
							onPress={() => setScreen("list")}
							className="h-11 rounded-xl text-sm font-medium"
						>
							查看我的全部整改
						</Button>
					</div>
				</div>
			</div>
		);
	}

	// ============================================================
	// C4：新增 / 修改整改单（支持一次添加多项，统一底部提交）
	// ============================================================
	if (screen === "editor") {
		const isSubmitting = createSubmissions.isPending || submitRectifications.isPending;
		const canAddAnother =
			editorMode === "create" &&
			drafts.length < 20 &&
			(maxItems === 0 || drafts.length < remainingQuota);

		return (
			<div className="flex min-h-dvh flex-col bg-[#f4f4f6]">
				{/* 顶部返回栏 */}
				<header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-sm">
					<div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
						<button
							type="button"
							onClick={() => setScreen("list")}
							className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-950"
						>
							<ArrowLeft className="size-4" />
							<span>{editorMode === "create" ? "新增整改" : "修改整改"}</span>
						</button>
						<span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 tabular-nums">
							共 {drafts.length} 项
						</span>
					</div>
				</header>

				<main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-4 pb-32">
					<div className="rounded-xl bg-zinc-200/60 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-600">
						<span className="font-semibold text-zinc-900">
							{assignee?.name}
							{assignee?.label ? ` · ${assignee.label}` : ""}
						</span>{" "}
						· {meta.title}
						{meta.description ? ` — ${meta.description}` : ""}
					</div>

					{drafts.map((draft, idx) => {
						const v = draftValidations[idx];
						return (
							<section
								key={draft.localKey}
								className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-2xs"
							>
								{/* 项头：序号 + 实时完整度徽章 + 删除 */}
								<div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2.5">
									<div className="flex min-w-0 items-center gap-2">
										<span className="text-sm font-semibold text-zinc-950">
											{editorMode === "create"
												? `整改项 ${idx + 1}`
												: "修改整改项"}
										</span>
										{v?.valid ? (
											<span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
												<Check className="size-3" />
												已填好
											</span>
										) : v?.uploading ? (
											<span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
												上传中…
											</span>
										) : (
											<span className="truncate rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
												还缺 {v?.missing.join("、")}
											</span>
										)}
									</div>

									{editorMode === "create" && drafts.length > 1 && (
										<button
											type="button"
											onClick={() =>
												setDrafts((prev) =>
													prev.filter(
														(x) => x.localKey !== draft.localKey,
													),
												)
											}
											className="inline-flex shrink-0 items-center gap-1 text-xs text-zinc-400 hover:text-rose-600"
										>
											<Trash2 className="size-3.5" />
											删除
										</button>
									)}
								</div>

								{/* 驳回原因提示 */}
								{draft.rejectedReason && (
									<div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
										<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-rose-500" />
										<span>管理员驳回原因：{draft.rejectedReason}</span>
									</div>
								)}

								{/* 1. 问题描述 */}
								<div className="space-y-1.5">
									<p className="text-xs font-semibold text-zinc-900">
										问题描述{" "}
										{!draft.readonlyOriginal && (
											<span className="text-rose-500">*</span>
										)}
									</p>
									{draft.readonlyOriginal ? (
										<p className="rounded-xl bg-zinc-50 px-3 py-2.5 text-xs leading-relaxed text-zinc-800">
											{draft.description || "（见下方现场照片）"}
										</p>
									) : (
										<TextArea
											fullWidth
											rows={2}
											value={draft.description}
											onChange={(e) =>
												updateDraft(draft.localKey, (prev) => ({
													...prev,
													description: e.target.value,
												}))
											}
											placeholder="例如：3 号楼东侧消防栓箱门无法闭合"
											className="text-sm"
										/>
									)}
								</div>

								{/* 2. 问题现场照片（整改前） */}
								<div className="space-y-1.5">
									<div className="flex items-center justify-between text-xs">
										<span className="font-semibold text-zinc-900">
											问题现场照片{" "}
											{!draft.readonlyOriginal && (
												<span className="text-rose-500">*</span>
											)}
										</span>
										<span className="text-[11px] text-zinc-400 tabular-nums">
											{draft.originalPhotos.length} / {maxPhotos}
										</span>
									</div>

									{draft.readonlyOriginal ? (
										draft.originalPhotos.length > 0 ? (
											<div className="grid grid-cols-3 gap-2">
												{draft.originalPhotos.map((p, pIdx) => (
													<button
														key={p.localId}
														type="button"
														onClick={() =>
															setLightbox({
																images: draft.originalPhotos.map(
																	(x, i) => ({
																		url: x.fullUrl,
																		alt: `现场照片 ${i + 1}`,
																	}),
																),
																index: pIdx,
															})
														}
														className="aspect-square overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100"
													>
														<img
															src={p.thumbUrl}
															alt={`现场照片 ${pIdx + 1}`}
															className="size-full object-cover"
														/>
													</button>
												))}
											</div>
										) : (
											<p className="text-xs text-zinc-400">无原图</p>
										)
									) : (
										<MobilePhotoUploader
											uploadUrl={uploadUrl}
											value={draft.originalPhotos}
											onChange={(next) =>
												updateDraft(draft.localKey, (prev) => ({
													...prev,
													originalPhotos: next,
												}))
											}
											maxCount={maxPhotos}
											squareTiles
											disabled={isSubmitting}
										/>
									)}
								</div>

								{/* 3. 整改后照片 */}
								<div className="space-y-1.5">
									<div className="flex items-center justify-between text-xs">
										<span className="font-semibold text-zinc-900">
											整改后照片 <span className="text-rose-500">*</span>
										</span>
										<span className="text-[11px] text-zinc-400 tabular-nums">
											{draft.rectificationPhotos.length} / {maxPhotos}
										</span>
									</div>
									<MobilePhotoUploader
										uploadUrl={uploadUrl}
										value={draft.rectificationPhotos}
										onChange={(next) =>
											updateDraft(draft.localKey, (prev) => ({
												...prev,
												rectificationPhotos: next,
											}))
										}
										maxCount={maxPhotos}
										squareTiles
										disabled={isSubmitting}
									/>
								</div>

								{/* 4. 整改说明 */}
								<div className="space-y-1.5">
									<p className="text-xs font-semibold text-zinc-900">
										整改说明{" "}
										<span className="font-normal text-zinc-400">
											{meta.require_rectification_note
												? "（必填）"
												: "（选填）"}
										</span>
									</p>
									<TextArea
										fullWidth
										rows={2}
										value={draft.note}
										onChange={(e) =>
											updateDraft(draft.localKey, (prev) => ({
												...prev,
												note: e.target.value,
											}))
										}
										placeholder="简要说明采取的整改措施…"
										className="text-sm"
									/>
								</div>
							</section>
						);
					})}

					{canAddAnother && (
						<button
							type="button"
							onClick={() => setDrafts((prev) => [...prev, createEmptyDraft()])}
							className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-zinc-300 bg-white py-3.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-500 hover:bg-zinc-50 active:scale-[0.99]"
						>
							<Plus className="size-4" />
							添加一项整改
						</button>
					)}
				</main>

				{/* 底部统一提交栏 */}
				<footer className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200/80 bg-white/95 backdrop-blur-sm">
					<div className="mx-auto max-w-md space-y-2 px-4 pt-2.5">
						{firstInvalidIdx !== -1 && (
							<p className="truncate text-center text-[11px] text-amber-700">
								{anyUploading
									? "有照片正在上传，请稍候…"
									: drafts.length > 1
										? `第 ${firstInvalidIdx + 1} 项还缺：${draftValidations[firstInvalidIdx]?.missing.join("、")}`
										: `还缺：${draftValidations[0]?.missing.join("、")}`}
							</p>
						)}
						<Button
							fullWidth
							isDisabled={!allDraftsValid || isSubmitting}
							onPress={() => void handleSubmitEditor()}
							className="h-11 rounded-xl bg-zinc-900 text-sm font-medium text-white hover:bg-zinc-800 disabled:bg-zinc-300 disabled:text-zinc-500"
						>
							{isSubmitting
								? "正在提交…"
								: editorMode === "create"
									? `提交 ${drafts.length} 项整改`
									: "重新提交整改"}
						</Button>
					</div>
				</footer>

				<PhotoLightbox
					images={lightbox?.images ?? []}
					index={lightbox ? lightbox.index : null}
					onChange={(idx) =>
						setLightbox((prev) =>
							prev && idx !== null ? { ...prev, index: idx } : null,
						)
					}
				/>
			</div>
		);
	}

	// ============================================================
	// C3：我的提交
	// ============================================================
	const rejectedCnt = myIssues.filter((i) => i.status === "rejected").length;
	const rectifiedCnt = myIssues.filter((i) => i.status === "rectified").length;
	const pendingCnt = myIssues.filter((i) => i.status === "pending").length;

	return (
		<div className="flex min-h-dvh flex-col bg-[#f4f4f6]">
			{/* 顶部身份与摘要区 */}
			<header className="border-b border-zinc-200/80 bg-white">
				<div className="mx-auto max-w-md px-4 pt-4 pb-3.5">
					<div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
						<span className="truncate font-medium">{meta.title}</span>
						<button
							type="button"
							onClick={clearAssignee}
							className="shrink-0 font-medium text-zinc-500 underline-offset-2 hover:text-zinc-950 hover:underline"
						>
							不是我？
						</button>
					</div>

					<div className="mt-2.5 flex items-baseline gap-2">
						<h1 className="text-xl font-semibold tracking-tight text-zinc-950">
							{assignee?.name ?? "我的提交"}
						</h1>
						{assignee?.label && (
							<span className="text-xs text-zinc-400">{assignee.label}</span>
						)}
					</div>

					<p className="mt-1 text-xs text-zinc-500">
						{myIssues.length === 0
							? "暂未提交整改记录"
							: `${myIssues.length} 项整改${
									rejectedCnt > 0
										? ` · ${rejectedCnt} 项被驳回，需要重新提交`
										: ""
								}${pendingCnt > 0 ? ` · ${pendingCnt} 项待整改` : ""}`}
					</p>

					{meta.description && (
						<p className="mt-2.5 rounded-xl bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-600">
							{meta.description}
						</p>
					)}

					{isClosed && (
						<div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
							该表单已关闭收集，当前仅支持查看已提交内容。
						</div>
					)}

					{/* 筛选 Tabs */}
					<div className="mt-3.5 inline-flex items-center gap-1 rounded-xl bg-zinc-100 p-1 text-xs">
						{[
							{ key: "all", label: `全部 ${myIssues.length}` },
							...(pendingCnt > 0
								? [{ key: "pending", label: `待整改 ${pendingCnt}` }]
								: []),
							{ key: "rectified", label: `已提交 ${rectifiedCnt}` },
							{ key: "rejected", label: `被驳回 ${rejectedCnt}` },
						].map((t) => (
							<button
								key={t.key}
								type="button"
								onClick={() => setListFilter(t.key as "all" | IssueStatus)}
								className={cn(
									"rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition",
									listFilter === t.key
										? "bg-white text-zinc-950 shadow-2xs"
										: "text-zinc-500",
								)}
							>
								{t.label}
							</button>
						))}
					</div>
				</div>
			</header>

			{/* 提交列表 */}
			<main className="mx-auto w-full max-w-md flex-1 space-y-3 px-4 py-4 pb-28">
				{issuesQuery.isLoading ? (
					<div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-500">
						<Spinner size="sm" />
						加载我的整改记录…
					</div>
				) : filteredMyIssues.length === 0 ? (
					<div className="rounded-2xl border border-dashed border-zinc-300 bg-white/70 px-5 py-12 text-center">
						<p className="text-sm font-medium text-zinc-700">
							{myIssues.length === 0 ? "还没有提交过整改" : "当前分类下暂无记录"}
						</p>
						{isSelfReport && !isClosed && (
							<p className="mt-1 text-xs text-zinc-400">
								点击下方「新增整改」，可一次性添加多项整改并统一提交
							</p>
						)}
					</div>
				) : (
					filteredMyIssues.map((iss) => {
						const isRejected = iss.status === "rejected";
						const isPending = iss.status === "pending";
						const recPhotos = iss.rectification?.photos ?? [];
						return (
							<article
								key={iss.id}
								className={cn(
									"space-y-3 rounded-2xl border bg-white p-4 shadow-2xs",
									isRejected ? "border-rose-200" : "border-zinc-200/80",
								)}
							>
								<div className="flex items-start justify-between gap-2">
									<p className="text-sm font-medium leading-snug text-zinc-950">
										{iss.description || "（见现场照片）"}
									</p>
									<IssueStatusBadge
										status={iss.status}
										label={isRejected ? "被驳回" : undefined}
									/>
								</div>

								{isRejected && (
									<div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
										<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-rose-500" />
										<span>
											{iss.rectification?.rejected_reason ||
												"管理员已驳回，请核对照片后重新提交"}
										</span>
									</div>
								)}

								{/* 照片缩略图预览行 */}
								{(iss.original_photos.length > 0 || recPhotos.length > 0) && (
									<div className="flex items-center gap-2 overflow-x-auto pb-0.5">
										{iss.original_photos.slice(0, 3).map((p, idx) => (
											<button
												key={`orig-${p.media_id}`}
												type="button"
												onClick={() =>
													setLightbox({
														images: [
															...iss.original_photos.map((x, i) => ({
																url: x.full_url,
																alt: `现场照片 ${i + 1}`,
															})),
															...recPhotos.map((x, i) => ({
																url: x.full_url,
																alt: `整改后照片 ${i + 1}`,
															})),
														],
														index: idx,
													})
												}
												className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
											>
												<img
													src={p.thumb_url}
													alt="整改前"
													className="size-full object-cover"
												/>
												<span className="absolute bottom-0 inset-x-0 bg-black/55 py-0.5 text-center text-[9px] text-white">
													整改前
												</span>
											</button>
										))}
										{recPhotos.slice(0, 3).map((p, idx) => (
											<button
												key={`rec-${p.media_id}`}
												type="button"
												onClick={() =>
													setLightbox({
														images: [
															...iss.original_photos.map((x, i) => ({
																url: x.full_url,
																alt: `现场照片 ${i + 1}`,
															})),
															...recPhotos.map((x, i) => ({
																url: x.full_url,
																alt: `整改后照片 ${i + 1}`,
															})),
														],
														index: iss.original_photos.length + idx,
													})
												}
												className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
											>
												<img
													src={p.thumb_url}
													alt="整改后"
													className="size-full object-cover"
												/>
												<span className="absolute bottom-0 inset-x-0 bg-emerald-700/80 py-0.5 text-center text-[9px] text-white">
													整改后
												</span>
											</button>
										))}
									</div>
								)}

								{iss.rectification?.note && (
									<p className="text-xs text-zinc-500">
										说明：{iss.rectification.note}
									</p>
								)}

								<div className="flex items-center justify-between pt-1 text-[11px] text-zinc-400">
									<span>
										现场 {iss.original_photos.length} 张 · 整改后{" "}
										{recPhotos.length} 张
									</span>
									<span className="tabular-nums">
										{formatRelativeTime(
											iss.rectification?.submitted_at ?? iss.updated_at,
										)}
									</span>
								</div>

								{!isClosed && (isRejected || isPending) && (
									<Button
										fullWidth
										onPress={() => openEditEditor(iss)}
										className="h-10 rounded-xl bg-zinc-900 text-xs font-medium text-white hover:bg-zinc-800"
									>
										{isRejected ? "修改后重新提交" : "去上传整改照片"}
									</Button>
								)}

								{!isClosed && iss.status === "rectified" && (
									<div className="flex justify-end">
										<button
											type="button"
											onClick={() => openEditEditor(iss)}
											className="text-xs font-medium text-zinc-500 hover:text-zinc-950"
										>
											补充或修改 →
										</button>
									</div>
								)}
							</article>
						);
					})
				)}
			</main>

			{/* 底部主动作按钮：+ 新增整改（self_report 模式） */}
			{isSelfReport && !isClosed && (
				<footer className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200/80 bg-white/95 backdrop-blur-sm">
					<div className="mx-auto max-w-md px-4 pt-2.5">
						<Button
							fullWidth
							isDisabled={maxItems > 0 && remainingQuota <= 0}
							onPress={openCreateEditor}
							className="h-11 rounded-xl bg-zinc-900 text-sm font-medium text-white hover:bg-zinc-800 disabled:bg-zinc-300"
						>
							<Plus className="size-4" />
							{maxItems > 0 && remainingQuota <= 0
								? `已达提交上限（${maxItems} 项）`
								: "新增整改"}
						</Button>
					</div>
				</footer>
			)}

			<PhotoLightbox
				images={lightbox?.images ?? []}
				index={lightbox ? lightbox.index : null}
				onChange={(idx) =>
					setLightbox((prev) => (prev && idx !== null ? { ...prev, index: idx } : null))
				}
			/>
		</div>
	);
}
