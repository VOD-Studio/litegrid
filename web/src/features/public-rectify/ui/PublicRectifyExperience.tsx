import { getIssueDisplayTitle, type IssueDTO, type IssueStatus } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	Alert,
	Avatar,
	Button,
	Card,
	Chip,
	Input,
	Label,
	ProgressBar,
	SearchField,
	Separator,
	Spinner,
	Tabs,
	TextArea,
	TextField,
} from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatDateTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import {
	ArrowLeft,
	Check,
	ChevronRight,
	Inbox,
	KeyRound,
	Lock,
	Pencil,
	Plus,
	Send,
	UserCheck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useClaimPublicIssue,
	usePublicAssigneeIssues,
	usePublicAssigneesOverview,
	usePublicFormMeta,
	usePublicUnassignedIssues,
	useSubmitRectifications,
	useUnlockPublicForm,
} from "../api/public-api";
import { PublicAddIssueDialog } from "./PublicAddIssueDialog";

export interface PublicRectifyExperienceProps {
	token: string;
	/** 可选单人直达参数（来自 A4 单人直达链接 ?a=） */
	initialAssigneeId?: string;
}

interface IssueDraftState {
	status: "partial" | "rectified";
	photos: UploadedPhotoItem[];
	note: string;
	dirty: boolean;
}

function buildInitialDraft(iss: IssueDTO): IssueDraftState {
	return {
		status: iss.status === "partial" ? "partial" : "rectified",
		photos: (iss.rectification?.photos ?? []).map((p) => ({
			localId: p.media_id,
			mediaId: p.media_id,
			thumbUrl: p.thumb_url,
			fullUrl: p.full_url,
			status: "done",
			progress: 100,
		})),
		note: iss.rectification?.note ?? "",
		dirty: false,
	};
}

/**
 * 移动端免登录整改填报主体验（全 HeroUI v3 组件）：
 * 1. 输入口令（若开启）
 * 2. 选择姓名（全员展示「已整改/总数」、部分整改与驳回标记）或进入「待认领 / 未指派」池
 * 3. 支持随时「+ 新增问题」（可指派给任意人或暂不指派）与原子认领待认领问题
 * 4. 对名下问题选择「部分整改」或「完全整改」并拍照/填说明，底部统一提交
 * 5. 提交成功页。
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
	const [draftMap, setDraftMap] = useState<Record<string, IssueDraftState>>({});
	const [expandedRectified, setExpandedRectified] = useState<Record<string, boolean>>({});
	const [submittedSnapshot, setSubmittedSnapshot] = useState<IssueDTO[] | null>(null);
	const [viewingUnassigned, setViewingUnassigned] = useState(false);
	const [claimantId, setClaimantId] = useState("");
	const [addIssueOpen, setAddIssueOpen] = useState(false);
	const [addIssueDefaultAssignee, setAddIssueDefaultAssignee] = useState<string | null>(null);
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number;
	} | null>(null);

	const metaQuery = usePublicFormMeta(token);
	const unlock = useUnlockPublicForm(token);
	const meta = metaQuery.data;
	const canLoadContent = Boolean(meta?.unlocked);

	const assigneesQuery = usePublicAssigneesOverview(token, canLoadContent);
	const unassignedQuery = usePublicUnassignedIssues(token, canLoadContent && viewingUnassigned);
	const issuesQuery = usePublicAssigneeIssues(
		token,
		selectedAssigneeId,
		canLoadContent && !viewingUnassigned,
	);
	const submitRectifications = useSubmitRectifications(token, selectedAssigneeId ?? "");
	const claimIssue = useClaimPublicIssue(token);

	useEffect(() => {
		if (!initialAssigneeId) return;
		setSelectedAssigneeId(initialAssigneeId);
		try {
			window.localStorage.setItem(storageKey, initialAssigneeId);
		} catch {
			// ignore storage failure
		}
	}, [initialAssigneeId, storageKey]);

	const myIssues = issuesQuery.data?.issues ?? [];

	// 用服务端问题同步本地草稿（保留未提交的 dirty 编辑）
	useEffect(() => {
		if (myIssues.length === 0) return;
		setDraftMap((prev) => {
			const next: Record<string, IssueDraftState> = {};
			for (const iss of myIssues) {
				const existing = prev[iss.id];
				next[iss.id] = existing?.dirty ? existing : buildInitialDraft(iss);
			}
			return next;
		});
	}, [myIssues]);

	const assignees = assigneesQuery.data?.items ?? [];
	const formOverall = assigneesQuery.data?.overall ?? meta?.overall;
	const unassignedCount = assigneesQuery.data?.unassigned_count ?? meta?.unassigned_count ?? 0;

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
		setViewingUnassigned(false);
		setSubmittedSnapshot(null);
		setDraftMap({});
		setExpandedRectified({});
		setListFilter("all");
		try {
			window.localStorage.setItem(storageKey, id);
		} catch {
			// ignore
		}
	};

	const clearAssignee = () => {
		setSelectedAssigneeId(null);
		setViewingUnassigned(false);
		setSubmittedSnapshot(null);
		setDraftMap({});
		try {
			window.localStorage.removeItem(storageKey);
		} catch {
			// ignore
		}
	};

	const openAddIssue = (defaultId: string | null) => {
		setAddIssueDefaultAssignee(defaultId);
		setAddIssueOpen(true);
	};

	const maxPhotos = meta?.max_photos_per_field ?? 6;
	const isClosed = meta?.status === "closed";

	const filteredMyIssues = useMemo(() => {
		if (listFilter === "all") return myIssues;
		return myIssues.filter((i) => i.status === listFilter);
	}, [myIssues, listFilter]);

	const updateDraft = (issueId: string, updater: (prev: IssueDraftState) => IssueDraftState) => {
		setDraftMap((prev) => {
			const existing = prev[issueId];
			const base = existing ?? {
				status: "rectified" as const,
				photos: [],
				note: "",
				dirty: false,
			};
			return { ...prev, [issueId]: updater(base) };
		});
	};

	// 计算所有准备就绪可随底部按钮「统一提交」的问题项（支持 partial 与 rectified 各自校验规则）
	const readyItems = useMemo(() => {
		const list: Array<{
			issue_id: string;
			status: "partial" | "rectified";
			note: string;
			photo_ids: string[];
		}> = [];
		for (const iss of myIssues) {
			const d = draftMap[iss.id] ?? buildInitialDraft(iss);
			const alreadySubmitted = iss.status === "rectified" || iss.status === "partial";
			if (alreadySubmitted && !d.dirty) continue;

			const uploading = d.photos.some((p) => p.status === "uploading");
			const hasError = d.photos.some((p) => p.status === "error");
			if (uploading || hasError) continue;

			const doneIds = d.photos
				.filter((p) => p.status === "done" && Boolean(p.mediaId))
				.map((p) => p.mediaId as string);
			const trimmedNote = d.note.trim();

			if (d.status === "partial") {
				if (doneIds.length === 0 && trimmedNote.length === 0) continue;
			} else {
				if (doneIds.length === 0) continue;
				if (meta?.require_rectification_note && !trimmedNote) continue;
			}

			list.push({
				issue_id: iss.id,
				status: d.status,
				note: trimmedNote,
				photo_ids: doneIds,
			});
		}
		return list;
	}, [myIssues, draftMap, meta?.require_rectification_note]);

	const anyUploading = useMemo(
		() => Object.values(draftMap).some((d) => d.photos.some((p) => p.status === "uploading")),
		[draftMap],
	);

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

	const handleUnifiedSubmit = async () => {
		if (readyItems.length === 0 || isClosed) return;
		try {
			const res = await submitRectifications.mutateAsync(readyItems);
			setDraftMap((prev) => {
				const next = { ...prev };
				for (const item of readyItems) {
					if (next[item.issue_id]) {
						next[item.issue_id] = { ...next[item.issue_id], dirty: false };
					}
				}
				return next;
			});
			setExpandedRectified({});
			setSubmittedSnapshot(res.issues);
			toast.success(`已成功提交 ${readyItems.length} 项整改`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交失败，请重试");
		}
	};

	const handleClaimIssue = async (issueId: string, goToMyList = false) => {
		const targetAssigneeId = selectedAssigneeId || claimantId;
		if (!targetAssigneeId) {
			toast.error("请先选择认领人姓名");
			return;
		}
		try {
			await claimIssue.mutateAsync({ issueId, assignee_id: targetAssigneeId });
			const ownerName =
				assignees.find((a) => a.assignee.id === targetAssigneeId)?.assignee.name ?? "";
			toast.success(ownerName ? `已认领到「${ownerName}」名下` : "认领成功");
			if (goToMyList) {
				selectAssignee(targetAssigneeId);
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "认领失败，可能已被他人认领");
			void unassignedQuery.refetch();
		}
	};

	if (metaQuery.isLoading) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f4f6] text-xs text-muted">
				<Spinner size="sm" className="mr-2" />
				正在加载表单…
			</div>
		);
	}

	if (metaQuery.isError || !meta) {
		return (
			<div className="flex min-h-dvh flex-col items-center justify-center bg-[#f4f4f6] px-6 text-center">
				<div className="flex size-12 items-center justify-center rounded-2xl bg-default text-muted">
					<Lock className="size-5" />
				</div>
				<h1 className="mt-4 text-base font-semibold text-foreground">
					分享链接无效或已重置
				</h1>
				<p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted">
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
				<Card className="w-full max-w-sm">
					<Card.Content className="space-y-5 p-6">
						<div>
							<Chip size="sm" variant="soft" color="default">
								整改填报
							</Chip>
							<h1 className="mt-2 text-lg font-semibold tracking-tight text-foreground">
								{meta.title}
							</h1>
							{meta.description && (
								<p className="mt-1 text-xs leading-relaxed text-muted">
									{meta.description}
								</p>
							)}
						</div>

						<form onSubmit={(e) => void handleUnlock(e)} className="space-y-4">
							<TextField
								fullWidth
								isRequired
								value={passcodeInput}
								onChange={setPasscodeInput}
							>
								<Label className="inline-flex items-center gap-1.5">
									<KeyRound className="size-3.5 text-muted" />
									访问口令
								</Label>
								<Input
									autoFocus
									placeholder="输入管理员提供的口令"
									className="text-center font-mono text-base tracking-[0.2em]"
								/>
							</TextField>

							<Button
								type="submit"
								variant="primary"
								fullWidth
								isDisabled={!passcodeInput.trim() || unlock.isPending}
							>
								{unlock.isPending ? "验证中…" : "进入"}
							</Button>
						</form>
					</Card.Content>
				</Card>
				<p className="mt-5 text-[11px] text-muted">这份表单由管理员分享，无需注册登录</p>
			</div>
		);
	}

	// ============================================================
	// C2-B：待认领 / 未指派问题池
	// ============================================================
	if (viewingUnassigned) {
		const unassignedItems = unassignedQuery.data ?? [];
		const currentOwnerName = selectedAssigneeId
			? assignees.find((a) => a.assignee.id === selectedAssigneeId)?.assignee.name
			: undefined;
		const claimantOptions = assignees.map((ap) => ({
			value: ap.assignee.id,
			label: ap.assignee.display_name,
		}));

		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<header className="border-b border-border bg-surface">
					<div className="mx-auto max-w-md space-y-3 px-4 pt-4 pb-3.5">
						<div className="flex items-center justify-between gap-2">
							<Button
								size="sm"
								variant="ghost"
								onPress={() => setViewingUnassigned(false)}
								className="-ml-2 h-7 px-2 text-xs text-muted"
							>
								<ArrowLeft className="size-3.5" />
								{selectedAssigneeId ? "返回我的清单" : "返回选人页"}
							</Button>
							{!isClosed && (
								<Button
									size="sm"
									variant="primary"
									onPress={() => openAddIssue(null)}
									className="h-7 px-2.5 text-xs"
								>
									<Plus className="size-3.5" />
									新增问题
								</Button>
							)}
						</div>

						<div className="flex items-center justify-between gap-2">
							<div>
								<h1 className="text-xl font-semibold tracking-tight text-foreground">
									待认领 / 未指派
								</h1>
								<p className="mt-0.5 text-xs text-muted">
									认领后将转入对应责任人名下，随后可拍照提交整改。
								</p>
							</div>
							<Chip size="sm" variant="soft" color="warning">
								{unassignedItems.length} 项
							</Chip>
						</div>

						{!isClosed && !selectedAssigneeId && assignees.length > 0 && (
							<AppSelect
								label="选择认领人姓名"
								placeholder="先选你是哪一位，再点下方认领…"
								options={claimantOptions}
								value={claimantId}
								onChange={setClaimantId}
							/>
						)}

						{!isClosed && selectedAssigneeId && currentOwnerName && (
							<p className="rounded-xl bg-surface-secondary px-3 py-2 text-xs text-muted">
								当前身份：
								<strong className="text-foreground">{currentOwnerName}</strong>
								，点击问题卡片即可认领到你名下。
							</p>
						)}
					</div>
				</header>

				<main className="mx-auto max-w-md space-y-3 px-4 py-4 pb-10">
					{unassignedQuery.isLoading ? (
						<div className="flex items-center justify-center gap-2 py-16 text-xs text-muted">
							<Spinner size="sm" />
							加载待认领问题中…
						</div>
					) : unassignedItems.length === 0 ? (
						<Card variant="secondary" className="py-12 text-center">
							<Card.Content className="items-center gap-2">
								<Inbox className="size-7 text-muted" />
								<p className="text-sm font-medium text-foreground">
									当前没有待认领问题
								</p>
								<p className="text-xs text-muted">
									{isClosed
										? "该表单已关闭收集"
										: "发现新问题时，可随时点击「新增问题」录入"}
								</p>
							</Card.Content>
						</Card>
					) : (
						unassignedItems.map((iss, idx) => (
							<Card key={iss.id}>
								<Card.Content className="space-y-3 p-4">
									<div className="flex items-start justify-between gap-2">
										<div className="flex items-center gap-2">
											<span className="text-xs font-semibold text-muted">
												待认领 #{String(idx + 1).padStart(2, "0")}
											</span>
											<Chip size="sm" variant="soft" color="warning">
												未指派
											</Chip>
										</div>
										<span className="text-[11px] text-muted tabular-nums">
											{formatDateTime(iss.created_at)}
										</span>
									</div>

									<div className="space-y-1">
										<p className="text-sm font-semibold leading-snug text-foreground">
											{getIssueDisplayTitle(iss)}
										</p>
										{iss.title.trim() && iss.description.trim() && (
											<p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">
												{iss.description}
											</p>
										)}
									</div>

									{iss.original_photos.length > 0 && (
										<div className="grid grid-cols-3 gap-2">
											{iss.original_photos.map((p, pIdx) => (
												<button
													key={p.media_id}
													type="button"
													onClick={() =>
														setLightbox({
															images: iss.original_photos.map(
																(x, i) => ({
																	url: x.full_url,
																	alt: `现场原图 ${i + 1}`,
																}),
															),
															index: pIdx,
														})
													}
													className="aspect-square overflow-hidden rounded-xl border border-border bg-default"
												>
													<img
														src={p.thumb_url}
														alt={`现场原图 ${pIdx + 1}`}
														className="size-full object-cover"
													/>
												</button>
											))}
										</div>
									)}

									{!isClosed && (
										<div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
											{assignees.length === 0 ? (
												<span className="text-xs text-muted">
													暂无责任人名单，请联系管理员先导入名单
												</span>
											) : (
												<>
													<Button
														size="sm"
														variant="primary"
														className="flex-1"
														isDisabled={
															claimIssue.isPending ||
															(!selectedAssigneeId && !claimantId)
														}
														onPress={() =>
															void handleClaimIssue(iss.id, false)
														}
													>
														<UserCheck className="size-3.5" />
														{selectedAssigneeId
															? "认领到我名下"
															: "确认认领"}
													</Button>
													<Button
														size="sm"
														variant="secondary"
														isDisabled={
															claimIssue.isPending ||
															(!selectedAssigneeId && !claimantId)
														}
														onPress={() =>
															void handleClaimIssue(iss.id, true)
														}
													>
														认领并去整改
													</Button>
												</>
											)}
										</div>
									)}
								</Card.Content>
							</Card>
						))
					)}
				</main>

				<PublicAddIssueDialog
					open={addIssueOpen}
					onClose={() => setAddIssueOpen(false)}
					token={token}
					assignees={assignees}
					defaultAssigneeId={addIssueDefaultAssignee}
					maxPhotos={maxPhotos}
				/>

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
	// C2：你是哪一位？（显示全表进度、每人「已整改/总数」、待认领池与新增问题）
	// ============================================================
	if (!selectedAssigneeId) {
		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<div className="mx-auto max-w-md space-y-4 px-4 pt-6 pb-10">
					<div className="flex items-start justify-between gap-2">
						<div>
							<p className="text-xs font-medium text-muted">{meta.title}</p>
							<h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
								你是哪一位？
							</h1>
							<p className="mt-1 text-xs leading-relaxed text-muted">
								选择自己的姓名查看全部整改进度并提交；也可随时新增或认领待指派问题。
							</p>
						</div>
						{!isClosed && (
							<Button
								size="sm"
								variant="primary"
								onPress={() => openAddIssue(null)}
								className="mt-1 shrink-0"
							>
								<Plus className="size-3.5" />
								新增问题
							</Button>
						)}
					</div>

					{/* 全表整改进度总览 */}
					{formOverall && (
						<Card className="p-3.5">
							<div className="space-y-2">
								<div className="flex flex-wrap items-center justify-between gap-2 text-xs">
									<span className="font-medium text-foreground tabular-nums">
										全表已整改 {formOverall.rectified} / {formOverall.total}
										{formOverall.partial > 0 && (
											<span className="ml-1.5 font-normal text-accent">
												· 部分 {formOverall.partial}
											</span>
										)}
									</span>
									<span className="font-semibold text-foreground tabular-nums">
										{formOverall.completion_rate}%
									</span>
								</div>
								<ProgressBar
									aria-label="全表整改进度"
									value={formOverall.completion_rate}
									size="sm"
									color={
										formOverall.completion_rate === 100 ? "success" : "accent"
									}
								>
									<ProgressBar.Track>
										<ProgressBar.Fill />
									</ProgressBar.Track>
								</ProgressBar>
							</div>
						</Card>
					)}

					{/* 待认领 / 未指派入口卡 */}
					{(unassignedCount > 0 || !isClosed) && (
						<button
							type="button"
							onClick={() => setViewingUnassigned(true)}
							className="flex w-full items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-white px-4 py-3 text-left shadow-2xs transition hover:bg-surface-secondary"
						>
							<div className="flex min-w-0 items-center gap-3">
								<div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning">
									<Inbox className="size-4" />
								</div>
								<div className="min-w-0">
									<p className="text-sm font-semibold text-foreground">
										待认领 / 未指派
									</p>
									<p className="truncate text-xs text-muted">
										{unassignedCount > 0
											? "查看未指派问题并认领到自己名下"
											: "当前无未指派问题，可点此查看或新增"}
									</p>
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-1.5">
								<Chip
									size="sm"
									variant="soft"
									color={unassignedCount > 0 ? "warning" : "default"}
								>
									{unassignedCount} 项
								</Chip>
								<ChevronRight className="size-4 text-muted" />
							</div>
						</button>
					)}

					<SearchField
						aria-label="搜索姓名或部门"
						value={nameSearch}
						onChange={setNameSearch}
					>
						<SearchField.Group>
							<SearchField.SearchIcon />
							<SearchField.Input placeholder="搜索姓名或部门…" />
							<SearchField.ClearButton />
						</SearchField.Group>
					</SearchField>

					<Card className="overflow-hidden p-0">
						{assigneesQuery.isLoading ? (
							<div className="flex items-center justify-center gap-2 py-12 text-xs text-muted">
								<Spinner size="sm" />
								加载名单中…
							</div>
						) : filteredAssignees.length === 0 ? (
							<p className="py-12 text-center text-xs text-muted">
								{nameSearch ? "没有找到匹配的姓名" : "管理员暂未导入责任人名单"}
							</p>
						) : (
							<div className="divide-y divide-border">
								{filteredAssignees.map((ap) => {
									const isAllDone =
										ap.progress.total > 0 &&
										ap.progress.rectified === ap.progress.total;
									const partialCnt = ap.progress.partial ?? 0;
									return (
										<button
											key={ap.assignee.id}
											type="button"
											onClick={() => selectAssignee(ap.assignee.id)}
											className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-surface-secondary"
										>
											<div className="flex min-w-0 items-center gap-3">
												<Avatar size="sm">
													<Avatar.Fallback>
														{ap.assignee.name.slice(0, 1)}
													</Avatar.Fallback>
												</Avatar>
												<div className="min-w-0">
													<p className="truncate text-sm font-semibold text-foreground">
														{ap.assignee.name}
													</p>
													{ap.assignee.label && (
														<p className="truncate text-xs text-muted">
															{ap.assignee.label}
														</p>
													)}
												</div>
											</div>

											<div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
												<Chip
													size="sm"
													variant="soft"
													color={isAllDone ? "success" : "default"}
												>
													已整改 {ap.progress.rectified}/
													{ap.progress.total}
												</Chip>
												{partialCnt > 0 && (
													<Chip size="sm" variant="soft" color="accent">
														部分 {partialCnt}
													</Chip>
												)}
												{ap.progress.rejected > 0 && (
													<Chip size="sm" variant="soft" color="danger">
														驳回 {ap.progress.rejected}
													</Chip>
												)}
												<ChevronRight className="size-4 text-muted" />
											</div>
										</button>
									);
								})}
							</div>
						)}
					</Card>
				</div>

				<PublicAddIssueDialog
					open={addIssueOpen}
					onClose={() => setAddIssueOpen(false)}
					token={token}
					assignees={assignees}
					defaultAssigneeId={addIssueDefaultAssignee}
					maxPhotos={maxPhotos}
				/>
			</div>
		);
	}

	const assignee = issuesQuery.data?.assignee;
	const progress = issuesQuery.data?.progress ?? {
		total: 0,
		rectified: 0,
		partial: 0,
		pending: 0,
		rejected: 0,
		completion_rate: 0,
		state: "not_started" as const,
	};
	const uploadUrl = `/api/v1/public/forms/${token}/media`;

	// ============================================================
	// C5：提交成功页
	// ============================================================
	if (submittedSnapshot) {
		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<div className="mx-auto flex min-h-dvh max-w-md flex-col justify-between px-4 py-8">
					<div className="space-y-6 pt-6">
						<div className="text-center">
							<div className="mx-auto flex size-14 items-center justify-center rounded-full bg-success text-white shadow-xs">
								<Check className="size-7 stroke-[2.5]" />
							</div>
							<h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
								已提交 {submittedSnapshot.length} 项整改
							</h1>
							<p className="mt-1.5 text-xs leading-relaxed text-muted">
								{assignee?.name}
								，你的整改进展已同步给管理员；如需补充或修改可随时返回操作。
							</p>
						</div>

						<Card className="overflow-hidden p-0">
							<div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-muted">
								本次提交明细
							</div>
							<div className="divide-y divide-border">
								{submittedSnapshot.map((iss, idx) => (
									<div key={iss.id} className="space-y-1 px-4 py-3">
										<div className="flex items-start justify-between gap-2">
											<p className="text-xs font-medium text-foreground">
												{idx + 1}. {getIssueDisplayTitle(iss)}
											</p>
											<IssueStatusBadge status={iss.status} />
										</div>
										<p className="text-[11px] text-muted">
											整改照片 {iss.rectification?.photos.length ?? 0} 张
											{iss.rectification?.note
												? ` · ${iss.rectification.note}`
												: ""}
										</p>
									</div>
								))}
							</div>
						</Card>
					</div>

					<div className="safe-bottom pt-6">
						<Button
							fullWidth
							variant="primary"
							onPress={() => setSubmittedSnapshot(null)}
						>
							查看我的全部整改
						</Button>
					</div>
				</div>
			</div>
		);
	}

	// ============================================================
	// C3 + C4：我的整改清单（展示全部状态、支持部分/完全整改、新增问题与待认领入口）
	// ============================================================
	const pendingCnt = myIssues.filter((i) => i.status === "pending").length;
	const partialCnt = myIssues.filter((i) => i.status === "partial").length;
	const rejectedCnt = myIssues.filter((i) => i.status === "rejected").length;
	const rectifiedCnt = myIssues.filter((i) => i.status === "rectified").length;

	return (
		<div className="flex min-h-dvh flex-col bg-[#f4f4f6]">
			{/* 顶部身份与进度条 */}
			<header className="border-b border-border bg-surface">
				<div className="mx-auto max-w-md space-y-3 px-4 pt-4 pb-3.5">
					<div className="flex items-center justify-between gap-2">
						<span className="truncate text-xs font-medium text-muted">
							{meta.title}
						</span>
						<Button
							size="sm"
							variant="ghost"
							onPress={clearAssignee}
							className="h-7 shrink-0 px-2 text-xs text-muted"
						>
							不是我？切换姓名
						</Button>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-baseline gap-2">
							<h1 className="text-xl font-semibold tracking-tight text-foreground">
								{assignee?.name ?? "我的整改"}
							</h1>
							{assignee?.label && (
								<span className="text-xs text-muted">{assignee.label}</span>
							)}
						</div>
						<div className="flex flex-wrap items-center gap-1">
							<Chip
								size="sm"
								variant="soft"
								color={progress.completion_rate === 100 ? "success" : "accent"}
							>
								已整改 {progress.rectified} / {progress.total}
							</Chip>
							{(progress.partial ?? 0) > 0 && (
								<Chip size="sm" variant="soft" color="accent">
									部分 {progress.partial}
								</Chip>
							)}
						</div>
					</div>

					<ProgressBar
						aria-label="我的整改进度"
						value={progress.completion_rate}
						size="sm"
						color={progress.completion_rate === 100 ? "success" : "accent"}
					>
						<ProgressBar.Track>
							<ProgressBar.Fill />
						</ProgressBar.Track>
					</ProgressBar>

					{/* 快捷协作栏：待认领池 + 新增问题 */}
					<div className="flex items-center gap-2">
						<Button
							size="sm"
							variant="secondary"
							onPress={() => setViewingUnassigned(true)}
							className="h-8 flex-1 text-xs"
						>
							<Inbox className="size-3.5 text-warning" />
							待认领（{unassignedCount}）
						</Button>
						{!isClosed && (
							<Button
								size="sm"
								variant="secondary"
								onPress={() => openAddIssue(selectedAssigneeId)}
								className="h-8 flex-1 text-xs"
							>
								<Plus className="size-3.5" />
								新增问题
							</Button>
						)}
					</div>

					{meta.description && (
						<Alert status="default">
							<Alert.Content>
								<Alert.Description className="text-xs">
									{meta.description}
								</Alert.Description>
							</Alert.Content>
						</Alert>
					)}

					{isClosed && (
						<Alert status="warning">
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Description className="text-xs">
									该表单已关闭收集，当前仅支持查看已提交内容。
								</Alert.Description>
							</Alert.Content>
						</Alert>
					)}

					<div className="-mx-1 overflow-x-auto px-1">
						<Tabs
							selectedKey={listFilter}
							onSelectionChange={(k) =>
								setListFilter(String(k) as "all" | IssueStatus)
							}
						>
							<Tabs.ListContainer>
								<Tabs.List aria-label="筛选我的整改项">
									<Tabs.Tab id="all">
										全部 {myIssues.length}
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="pending">
										待整改 {pendingCnt}
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="partial">
										部分整改 {partialCnt}
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="rejected">
										被驳回 {rejectedCnt}
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="rectified">
										完全整改 {rectifiedCnt}
										<Tabs.Indicator />
									</Tabs.Tab>
								</Tabs.List>
							</Tabs.ListContainer>
						</Tabs>
					</div>
				</div>
			</header>

			{/* 问题清单 */}
			<main className="mx-auto w-full max-w-md flex-1 space-y-3.5 px-4 py-4 pb-32">
				{issuesQuery.isLoading ? (
					<div className="flex items-center justify-center gap-2 py-16 text-xs text-muted">
						<Spinner size="sm" />
						正在加载分配给你的整改问题…
					</div>
				) : filteredMyIssues.length === 0 ? (
					<Card variant="secondary" className="py-12 text-center">
						<Card.Content className="items-center gap-2">
							<p className="text-sm font-medium text-foreground">
								{myIssues.length === 0
									? "你名下暂时还没有整改问题"
									: "当前分类下暂无问题"}
							</p>
							<p className="text-xs text-muted">
								{myIssues.length === 0
									? unassignedCount > 0
										? `待认领池还有 ${unassignedCount} 条未指派问题，可前往认领或主动新增`
										: "可点击上方「新增问题」录入新发现的问题"
									: "切换上方标签查看其他状态的问题"}
							</p>
						</Card.Content>
					</Card>
				) : (
					filteredMyIssues.map((iss, idx) => {
						const draft = draftMap[iss.id] ?? buildInitialDraft(iss);
						const isRejected = iss.status === "rejected";
						const isPartial = iss.status === "partial";
						const isRectified = iss.status === "rectified";
						const showEditor = !isClosed && (!isRectified || expandedRectified[iss.id]);
						const donePhotoCount = draft.photos.filter(
							(p) => p.status === "done" && Boolean(p.mediaId),
						).length;
						const hasNote = Boolean(draft.note.trim());
						const isReady =
							draft.status === "partial"
								? donePhotoCount > 0 || hasNote
								: donePhotoCount > 0 &&
									(!meta.require_rectification_note || hasNote);
						const waitingLabel =
							draft.status === "partial"
								? "需填说明或传照片"
								: donePhotoCount === 0
									? "待上传整改照"
									: "待填整改说明";

						return (
							<Card key={iss.id}>
								<Card.Header className="flex-row items-center justify-between gap-2 pb-1">
									<div className="flex items-center gap-2">
										<span className="text-xs font-semibold text-muted">
											问题 #{String(idx + 1).padStart(2, "0")}
										</span>
										<IssueStatusBadge
											status={iss.status}
											label={isRejected ? "被驳回" : undefined}
										/>
									</div>
									{showEditor && (
										<Chip
											size="sm"
											variant="soft"
											color={
												isPartial && !draft.dirty
													? "accent"
													: isReady
														? "success"
														: "default"
											}
										>
											{isPartial && !draft.dirty
												? "已暂存进展"
												: isReady
													? draft.status === "partial"
														? "可提交(部分)"
														: "已填好"
													: waitingLabel}
										</Chip>
									)}
								</Card.Header>

								<Card.Content className="space-y-3 pt-1">
									{/* 问题标题与描述 */}
									<div className="space-y-1">
										<p className="text-sm font-semibold leading-snug text-foreground">
											{getIssueDisplayTitle(iss)}
										</p>
										{iss.title.trim() && iss.description.trim() && (
											<p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">
												{iss.description}
											</p>
										)}
									</div>

									{/* 问题现场原图 */}
									{iss.original_photos.length > 0 && (
										<div className="space-y-1.5">
											<span className="text-[11px] font-medium text-muted">
												问题现场原图（点击查看大图）
											</span>
											<div className="grid grid-cols-3 gap-2">
												{iss.original_photos.map((p, pIdx) => (
													<button
														key={p.media_id}
														type="button"
														onClick={() =>
															setLightbox({
																images: iss.original_photos.map(
																	(x, i) => ({
																		url: x.full_url,
																		alt: `现场原图 ${i + 1}`,
																	}),
																),
																index: pIdx,
															})
														}
														className="aspect-square overflow-hidden rounded-xl border border-border bg-default"
													>
														<img
															src={p.thumb_url}
															alt={`现场原图 ${pIdx + 1}`}
															className="size-full object-cover"
														/>
													</button>
												))}
											</div>
										</div>
									)}

									{/* 管理员驳回原因 */}
									{isRejected && (
										<Alert status="danger">
											<Alert.Indicator />
											<Alert.Content>
												<Alert.Title className="text-xs">
													管理员已驳回，请重拍后提交
												</Alert.Title>
												{iss.rectification?.rejected_reason && (
													<Alert.Description className="text-xs">
														{iss.rectification.rejected_reason}
													</Alert.Description>
												)}
											</Alert.Content>
										</Alert>
									)}

									{isPartial && iss.rectification?.submitted_at && (
										<p className="text-[11px] text-accent tabular-nums">
											上次部分整改提交于{" "}
											{formatDateTime(iss.rectification.submitted_at)}
										</p>
									)}

									<Separator />

									{/* 编辑态（待整改 / 部分整改 / 被驳回 / 点击修改） */}
									{showEditor ? (
										<div className="space-y-3">
											{/* 整改程度选择：部分整改 / 完全整改 */}
											<div className="space-y-1.5">
												<div className="flex items-center justify-between gap-2">
													<span className="text-xs font-medium text-foreground">
														整改程度
													</span>
													<div
														role="radiogroup"
														aria-label={`问题 ${idx + 1} 整改程度`}
														className="inline-flex rounded-xl border border-border bg-surface-secondary p-0.5 text-xs"
													>
														<button
															type="button"
															role="radio"
															aria-checked={
																draft.status === "partial"
															}
															onClick={() =>
																updateDraft(iss.id, (prev) => ({
																	...prev,
																	status: "partial",
																	dirty: true,
																}))
															}
															className={cn(
																"rounded-lg px-2.5 py-1 font-medium transition",
																draft.status === "partial"
																	? "bg-accent text-accent-foreground shadow-2xs"
																	: "text-zinc-600 hover:text-zinc-900",
															)}
														>
															部分整改
														</button>
														<button
															type="button"
															role="radio"
															aria-checked={
																draft.status === "rectified"
															}
															onClick={() =>
																updateDraft(iss.id, (prev) => ({
																	...prev,
																	status: "rectified",
																	dirty: true,
																}))
															}
															className={cn(
																"rounded-lg px-2.5 py-1 font-medium transition",
																draft.status === "rectified"
																	? "bg-emerald-600 text-white shadow-2xs"
																	: "text-zinc-600 hover:text-zinc-900",
															)}
														>
															完全整改
														</button>
													</div>
												</div>
												<p className="text-[11px] text-muted">
													{draft.status === "partial"
														? "可仅填进度说明或上传阶段性照片（至少一项）；不计入已完成分子"
														: meta.require_rectification_note
															? "需至少上传 1 张整改后照片，并填写整改文字说明"
															: "需至少上传 1 张整改后照片"}
												</p>
											</div>

											<div className="space-y-1.5">
												<div className="flex items-center justify-between text-xs">
													<span className="font-medium text-foreground">
														{draft.status === "partial"
															? "阶段性照片（选填）"
															: "整改后照片 "}
														{draft.status === "rectified" && (
															<span className="text-danger">*</span>
														)}
													</span>
													<span className="text-[11px] text-muted tabular-nums">
														{draft.photos.length} / {maxPhotos}
													</span>
												</div>
												<MobilePhotoUploader
													uploadUrl={uploadUrl}
													value={draft.photos}
													onChange={(nextPhotos) =>
														updateDraft(iss.id, (prev) => ({
															...prev,
															photos: nextPhotos,
															dirty: true,
														}))
													}
													maxCount={maxPhotos}
													squareTiles
													disabled={submitRectifications.isPending}
												/>
											</div>

											<TextField
												fullWidth
												isRequired={
													draft.status === "rectified" &&
													meta.require_rectification_note
												}
												value={draft.note}
												onChange={(val) =>
													updateDraft(iss.id, (prev) => ({
														...prev,
														note: val,
														dirty: true,
													}))
												}
											>
												<Label className="text-xs">
													{draft.status === "partial"
														? "进度说明（与照片至少填一项）"
														: `整改说明（${meta.require_rectification_note ? "必填" : "选填"}）`}
												</Label>
												<TextArea
													rows={2}
													placeholder={
														draft.status === "partial"
															? "说明当前整改进度与预计完成时间…"
															: "简要说明已采取的整改措施…"
													}
													className="text-sm"
												/>
											</TextField>
										</div>
									) : (
										/* 完全整改只读预览态（展示整改时间与照片） */
										<div className="space-y-2.5">
											{iss.rectification &&
												iss.rectification.photos.length > 0 && (
													<div className="grid grid-cols-3 gap-2">
														{iss.rectification.photos.map((p, pIdx) => (
															<button
																key={p.media_id}
																type="button"
																onClick={() =>
																	setLightbox({
																		images:
																			iss.rectification?.photos.map(
																				(x, i) => ({
																					url: x.full_url,
																					alt: `整改后 ${i + 1}`,
																				}),
																			) ?? [],
																		index: pIdx,
																	})
																}
																className="aspect-square overflow-hidden rounded-xl border border-border bg-default"
															>
																<img
																	src={p.thumb_url}
																	alt={`整改后 ${pIdx + 1}`}
																	className="size-full object-cover"
																/>
															</button>
														))}
													</div>
												)}
											{iss.rectification?.note && (
												<p className="text-xs text-muted">
													整改说明：{iss.rectification.note}
												</p>
											)}
											<div className="flex items-center justify-between text-[11px] text-muted">
												<span className="tabular-nums">
													整改时间：
													{formatDateTime(
														iss.rectification?.submitted_at,
													)}
												</span>
												{!isClosed && (
													<Button
														size="sm"
														variant="outline"
														onPress={() =>
															setExpandedRectified((prev) => ({
																...prev,
																[iss.id]: true,
															}))
														}
													>
														<Pencil className="size-3" />
														修改整改
													</Button>
												)}
											</div>
										</div>
									)}
								</Card.Content>
							</Card>
						);
					})
				)}
			</main>

			{/* 全页唯一底部统一提交栏 */}
			{!isClosed && myIssues.length > 0 && (
				<footer className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-sm">
					<div className="mx-auto max-w-md space-y-1.5 px-4 pt-2.5">
						<p className="text-center text-[11px] text-muted">
							{anyUploading
								? "有照片正在上传，请稍候…"
								: readyItems.length > 0
									? `已填好 ${readyItems.length} 项整改，点击下方按钮一次统一提交`
									: "上传整改照或切换「部分整改」填写进度说明后即可提交"}
						</p>
						<Button
							fullWidth
							variant="primary"
							isDisabled={
								readyItems.length === 0 ||
								anyUploading ||
								submitRectifications.isPending
							}
							onPress={() => void handleUnifiedSubmit()}
						>
							<Send className="size-4" />
							{submitRectifications.isPending
								? "正在提交…"
								: readyItems.length > 0
									? `统一提交整改（${readyItems.length} 项）`
									: "提交整改"}
						</Button>
					</div>
				</footer>
			)}

			<PublicAddIssueDialog
				open={addIssueOpen}
				onClose={() => setAddIssueOpen(false)}
				token={token}
				assignees={assignees}
				defaultAssigneeId={addIssueDefaultAssignee}
				maxPhotos={maxPhotos}
			/>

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
