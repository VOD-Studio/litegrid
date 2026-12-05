import type { IssueDTO, IssueStatus } from "@entities/form/model/types";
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
import { formatRelativeTime } from "@shared/lib/date";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { Check, ChevronRight, KeyRound, Lock, Pencil, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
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

interface IssueDraftState {
	photos: UploadedPhotoItem[];
	note: string;
	dirty: boolean;
}

function buildInitialDraft(iss: IssueDTO): IssueDraftState {
	return {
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
 * 问题完全由管理员配置并下发，责任人打开同一条分享链接：
 * 1. 输入口令（若开启）-> 2. 选择自己姓名 -> 3. 对名下所有待整改/被驳回问题逐项拍照填说明 -> 4. 底部统一点击一次提交 -> 5. 提交成功页。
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
		setSubmittedSnapshot(null);
		setDraftMap({});
		try {
			window.localStorage.removeItem(storageKey);
		} catch {
			// ignore
		}
	};

	const maxPhotos = meta?.max_photos_per_field ?? 6;
	const isClosed = meta?.status === "closed";

	const filteredMyIssues = useMemo(() => {
		if (listFilter === "all") return myIssues;
		return myIssues.filter((i) => i.status === listFilter);
	}, [myIssues, listFilter]);

	const updateDraft = (issueId: string, updater: (prev: IssueDraftState) => IssueDraftState) => {
		setDraftMap((prev) => {
			const cur = prev[issueId] ?? { photos: [], note: "", dirty: false };
			return { ...prev, [issueId]: updater(cur) };
		});
	};

	// 计算所有准备就绪可随底部按钮「统一提交」的问题项
	const readyItems = useMemo(() => {
		const list: Array<{ issue_id: string; note: string; photo_ids: string[] }> = [];
		for (const iss of myIssues) {
			const d = draftMap[iss.id] ?? buildInitialDraft(iss);
			const shouldInclude = iss.status !== "rectified" || d.dirty;
			if (!shouldInclude) continue;
			const uploading = d.photos.some((p) => p.status === "uploading");
			const hasError = d.photos.some((p) => p.status === "error");
			const doneIds = d.photos
				.filter((p) => p.status === "done" && Boolean(p.mediaId))
				.map((p) => p.mediaId as string);
			if (uploading || hasError || doneIds.length === 0) continue;
			if (meta?.require_rectification_note && !d.note.trim()) continue;
			// 对于被驳回但尚未修改的项，允许直接重提（只要照片和说明满足必填规则）
			list.push({
				issue_id: iss.id,
				note: d.note.trim(),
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
	// C2：你是哪一位？
	// ============================================================
	if (!selectedAssigneeId) {
		return (
			<div className="min-h-dvh bg-[#f4f4f6]">
				<div className="mx-auto max-w-md space-y-4 px-4 pt-6 pb-10">
					<div>
						<p className="text-xs font-medium text-muted">{meta.title}</p>
						<h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
							你是哪一位？
						</h1>
						<p className="mt-1 text-xs leading-relaxed text-muted">
							选择自己的姓名，查看管理员分配给你的整改问题并拍照提交。
						</p>
					</div>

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
								{filteredAssignees.map((ap) => (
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

										<div className="flex shrink-0 items-center gap-1.5">
											{ap.progress.rejected > 0 ? (
												<Chip size="sm" variant="soft" color="danger">
													{ap.progress.rejected} 项被驳回
												</Chip>
											) : ap.progress.total > 0 &&
												ap.progress.rectified === ap.progress.total ? (
												<Chip size="sm" variant="soft" color="success">
													已完成 {ap.progress.total}/{ap.progress.total}
												</Chip>
											) : (
												<Chip size="sm" variant="soft" color="default">
													待整改 {ap.progress.pending} 项
												</Chip>
											)}
											<ChevronRight className="size-4 text-muted" />
										</div>
									</button>
								))}
							</div>
						)}
					</Card>
				</div>
			</div>
		);
	}

	const assignee = issuesQuery.data?.assignee;
	const progress = issuesQuery.data?.progress ?? {
		total: 0,
		rectified: 0,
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
								，你的整改照片已同步给管理员；如需补充或修改可随时返回操作。
							</p>
						</div>

						<Card className="overflow-hidden p-0">
							<div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-muted">
								本次提交明细
							</div>
							<div className="divide-y divide-border">
								{submittedSnapshot.map((iss, idx) => (
									<div key={iss.id} className="px-4 py-3">
										<p className="text-xs font-medium text-foreground">
											{idx + 1}. {iss.description || "（见问题原图）"}
										</p>
										<p className="mt-1 text-[11px] text-muted">
											整改后照片 {iss.rectification?.photos.length ?? 0} 张 ·{" "}
											<span className="font-medium text-success">已提交</span>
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
	// C3 + C4：我的整改清单（仅展示管理员配置的问题，底部统一提交）
	// ============================================================
	const pendingCnt = myIssues.filter((i) => i.status === "pending").length;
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

					<div className="flex items-center justify-between gap-2">
						<div className="flex items-baseline gap-2">
							<h1 className="text-xl font-semibold tracking-tight text-foreground">
								{assignee?.name ?? "我的整改"}
							</h1>
							{assignee?.label && (
								<span className="text-xs text-muted">{assignee.label}</span>
							)}
						</div>
						<Chip
							size="sm"
							variant="soft"
							color={progress.completion_rate === 100 ? "success" : "accent"}
						>
							{progress.rectified} / {progress.total} 已完成
						</Chip>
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

					<Tabs
						selectedKey={listFilter}
						onSelectionChange={(k) => setListFilter(String(k) as "all" | IssueStatus)}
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
								<Tabs.Tab id="rejected">
									被驳回 {rejectedCnt}
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="rectified">
									已提交 {rectifiedCnt}
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>
					</Tabs>
				</div>
			</header>

			{/* 管理员配置的问题清单 */}
			<main className="mx-auto w-full max-w-md flex-1 space-y-3.5 px-4 py-4 pb-32">
				{issuesQuery.isLoading ? (
					<div className="flex items-center justify-center gap-2 py-16 text-xs text-muted">
						<Spinner size="sm" />
						正在加载分配给你的整改问题…
					</div>
				) : filteredMyIssues.length === 0 ? (
					<Card variant="secondary" className="py-12 text-center">
						<Card.Content className="items-center gap-1">
							<p className="text-sm font-medium text-foreground">
								{myIssues.length === 0
									? "管理员暂未向你下发整改问题"
									: "当前分类下暂无问题"}
							</p>
							<p className="text-xs text-muted">
								{myIssues.length === 0
									? "如有疑问请联系管理员确认"
									: "切换上方标签查看其他状态的问题"}
							</p>
						</Card.Content>
					</Card>
				) : (
					filteredMyIssues.map((iss, idx) => {
						const draft = draftMap[iss.id] ?? buildInitialDraft(iss);
						const isRejected = iss.status === "rejected";
						const isRectified = iss.status === "rectified";
						const showEditor = !isClosed && (!isRectified || expandedRectified[iss.id]);
						const donePhotoCount = draft.photos.filter(
							(p) => p.status === "done" && Boolean(p.mediaId),
						).length;
						const noteOk =
							!meta.require_rectification_note || Boolean(draft.note.trim());
						const isReady = donePhotoCount > 0 && noteOk;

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
											color={isReady ? "success" : "default"}
										>
											{isReady
												? "已填好"
												: donePhotoCount === 0
													? "待上传整改照"
													: "待填整改说明"}
										</Chip>
									)}
								</Card.Header>

								<Card.Content className="space-y-3 pt-1">
									{/* 管理员下发的问题描述 */}
									<p className="text-sm font-medium leading-relaxed text-foreground">
										{iss.description || "（请对照下方问题现场原图进行整改）"}
									</p>

									{/* 管理员附带的问题现场原图 */}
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

									<Separator />

									{/* 编辑态（待整改 / 被驳回 / 点击修改） */}
									{showEditor ? (
										<div className="space-y-3">
											<div className="space-y-1.5">
												<div className="flex items-center justify-between text-xs">
													<span className="font-medium text-foreground">
														整改后照片{" "}
														<span className="text-danger">*</span>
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
												isRequired={meta.require_rectification_note}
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
													整改说明（
													{meta.require_rectification_note
														? "必填"
														: "选填"}
													）
												</Label>
												<TextArea
													rows={2}
													placeholder="简要说明已采取的整改措施…"
													className="text-sm"
												/>
											</TextField>
										</div>
									) : (
										/* 已提交只读预览态 */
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
													提交于{" "}
													{formatRelativeTime(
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

			{/* 全页唯一底部统一提交栏（非写一个交一个！） */}
			{!isClosed && myIssues.length > 0 && (
				<footer className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-sm">
					<div className="mx-auto max-w-md space-y-1.5 px-4 pt-2.5">
						<p className="text-center text-[11px] text-muted">
							{anyUploading
								? "有照片正在上传，请稍候…"
								: readyItems.length > 0
									? `已填好 ${readyItems.length} 项整改，点击下方按钮一次统一提交`
									: "请先为待整改问题上传整改后照片"}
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
