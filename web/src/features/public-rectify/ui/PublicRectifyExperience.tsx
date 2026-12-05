import type { IssueDTO, PublicFormMetaDTO } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { Button, Input, Spinner, TextArea } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { useForm } from "@tanstack/react-form";
import {
	AlertTriangle,
	ArrowLeftRight,
	CheckCircle2,
	KeyRound,
	Lock,
	Search,
	Send,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	usePublicAssigneeIssues,
	usePublicAssignees,
	usePublicFormMeta,
	useSubmitRectifications,
	useUnlockPublicForm,
} from "../api/public-api";
import { passcodeSchema } from "../model/schema";

interface IssueDraft {
	note: string;
	photos: UploadedPhotoItem[];
	dirty: boolean;
}

export interface PublicRectifyExperienceProps {
	token: string;
	/** 从直达催办链接（?a=<assigneeId>）带入的初始责任人 ID */
	initialAssigneeId?: string;
}

/**
 * 移动端优先的分享填报页核心流程（独立极简壳，不套管理后台布局）：
 * 口令解锁 → 搜索/选择责任人 → 常驻身份条 → 逐题或批量拍照上传整改照片并提交。
 */
export function PublicRectifyExperience({
	token,
	initialAssigneeId,
}: PublicRectifyExperienceProps) {
	const metaQuery = usePublicFormMeta(token);
	const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | null>(
		initialAssigneeId ?? null,
	);
	const [search, setSearch] = useState("");
	const [drafts, setDrafts] = useState<Record<string, IssueDraft>>({});
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number | null;
	}>({ images: [], index: null });

	const meta = metaQuery.data;
	const unlocked = Boolean(meta?.unlocked);

	const assigneesQuery = usePublicAssignees(token, unlocked);
	const issuesQuery = usePublicAssigneeIssues(token, selectedAssigneeId, unlocked);
	const submitMutation = useSubmitRectifications(token, selectedAssigneeId ?? "");

	// 当选中责任人的问题列表加载或刷新后，用服务端最新快照初始化尚未编辑的草稿
	useEffect(() => {
		const issues = issuesQuery.data?.issues;
		if (!issues) return;
		setDrafts((prev) => {
			const next: Record<string, IssueDraft> = {};
			for (const iss of issues) {
				const existing = prev[iss.id];
				if (existing?.dirty) {
					next[iss.id] = existing;
				} else {
					next[iss.id] = {
						note: iss.rectification?.note ?? "",
						photos: (iss.rectification?.photos ?? []).map((p) => ({
							localId: p.media_id,
							mediaId: p.media_id,
							thumbUrl: p.thumb_url,
							fullUrl: p.full_url,
							status: "done",
							progress: 100,
						})),
						dirty: false,
					};
				}
			}
			return next;
		});
	}, [issuesQuery.data?.issues]);

	const filteredAssignees = useMemo(() => {
		const list = assigneesQuery.data ?? [];
		const q = search.trim().toLowerCase();
		if (!q) return list;
		return list.filter(
			(item) =>
				item.assignee.name.toLowerCase().includes(q) ||
				item.assignee.label.toLowerCase().includes(q),
		);
	}, [assigneesQuery.data, search]);

	const dirtyIssueIds = useMemo(() => {
		return Object.entries(drafts)
			.filter(([, d]) => d.dirty)
			.map(([id]) => id);
	}, [drafts]);

	if (metaQuery.isLoading) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-6">
				<div className="flex items-center gap-2.5 text-sm text-zinc-600">
					<Spinner size="sm" />
					正在加载表单...
				</div>
			</div>
		);
	}

	if (metaQuery.isError || !meta) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-6">
				<div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-xs">
					<div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
						<Lock className="size-5" />
					</div>
					<h1 className="text-base font-semibold text-zinc-900">链接无效或暂未开放</h1>
					<p className="mt-1.5 text-sm text-zinc-500">
						请联系管理员确认分享链接是否已重置，或表单是否已发布开启收集。
					</p>
				</div>
			</div>
		);
	}

	if (meta.requires_passcode && !meta.unlocked) {
		return <PasscodeGate token={token} meta={meta} />;
	}

	const isClosed = meta.status === "closed";

	const updateDraft = (issueId: string, updater: (prev: IssueDraft) => IssueDraft) => {
		setDrafts((prev) => {
			const cur = prev[issueId] ?? { note: "", photos: [], dirty: false };
			return { ...prev, [issueId]: updater(cur) };
		});
	};

	const validateAndSubmit = async (targetIssueIds: string[]) => {
		if (!selectedAssigneeId || isClosed) return;
		const payload: Array<{ issue_id: string; note: string; photo_ids: string[] }> = [];

		for (const issueId of targetIssueIds) {
			const d = drafts[issueId];
			if (!d) continue;
			if (d.photos.some((p) => p.status === "uploading")) {
				toast.error("仍有照片正在上传中，请稍候片刻再提交");
				return;
			}
			if (d.photos.some((p) => p.status === "error")) {
				toast.error("存在上传失败的照片，请点击重试或删除");
				return;
			}
			const photoIds = d.photos
				.map((p) => p.mediaId)
				.filter((id): id is string => Boolean(id));
			if (photoIds.length === 0) {
				toast.error("每条待提交问题请至少上传 1 张整改照片");
				return;
			}
			if (meta.require_rectification_note && !d.note.trim()) {
				toast.error("该表单要求填写整改文字说明");
				return;
			}
			payload.push({
				issue_id: issueId,
				note: d.note.trim(),
				photo_ids: photoIds,
			});
		}

		if (payload.length === 0) return;

		try {
			await submitMutation.mutateAsync(payload);
			setDrafts((prev) => {
				const next = { ...prev };
				for (const id of targetIssueIds) {
					if (next[id]) {
						next[id] = { ...next[id], dirty: false };
					}
				}
				return next;
			});
			toast.success(
				payload.length > 1 ? `已批量提交 ${payload.length} 条整改` : "整改已提交",
			);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交整改失败");
		}
	};

	// 未选责任人时展示全屏移动端选人页
	if (!selectedAssigneeId) {
		return (
			<div className="min-h-dvh bg-[#f4f5f7] pb-10">
				<div className="mx-auto max-w-lg px-4 pt-6">
					<div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs">
						<div className="flex items-start justify-between gap-2">
							<div>
								<p className="text-xs font-medium text-blue-600">问题整改收集单</p>
								<h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">
									{meta.title}
								</h1>
							</div>
							{isClosed && (
								<span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
									已关闭
								</span>
							)}
						</div>
						{meta.description && (
							<p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-600">
								{meta.description}
							</p>
						)}
					</div>

					<div className="mt-4 space-y-3">
						<div className="flex items-center justify-between px-1">
							<h2 className="text-sm font-semibold text-zinc-800">请选择你的姓名</h2>
							<span className="text-xs text-zinc-500">
								共 {assigneesQuery.data?.length ?? 0} 人
							</span>
						</div>

						<div className="relative">
							<Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
							<input
								type="search"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="搜索姓名或部门标签..."
								className="h-11 w-full rounded-xl border border-zinc-200 bg-white pr-4 pl-10 text-sm text-zinc-900 shadow-2xs outline-none focus:border-blue-500"
							/>
						</div>

						{assigneesQuery.isLoading ? (
							<div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
								<Spinner size="sm" />
								正在加载责任人名单...
							</div>
						) : filteredAssignees.length === 0 ? (
							<div className="rounded-2xl border border-dashed border-zinc-300 bg-white py-10 text-center text-sm text-zinc-500">
								未找到匹配的姓名
							</div>
						) : (
							<div className="space-y-2">
								{filteredAssignees.map(({ assignee, progress }) => {
									const hasRejected = progress.rejected > 0;
									const done =
										progress.total > 0 && progress.rectified === progress.total;
									return (
										<button
											key={assignee.id}
											type="button"
											onClick={() => setSelectedAssigneeId(assignee.id)}
											className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-zinc-200/90 bg-white px-4 py-3 text-left shadow-2xs transition hover:border-blue-400 active:scale-[0.99]"
										>
											<div className="min-w-0">
												<p className="truncate text-base font-medium text-zinc-900">
													{assignee.display_name}
												</p>
												<p className="mt-0.5 text-xs text-zinc-500">
													{progress.total === 0
														? "暂无待整改问题"
														: hasRejected
															? `有 ${progress.rejected} 条被退回需重改`
															: done
																? `已全部整改（${progress.rectified}/${progress.total}）`
																: `已整改 ${progress.rectified} / ${progress.total} 条`}
												</p>
											</div>
											<span
												className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
													hasRejected
														? "bg-red-100 text-red-700"
														: done
															? "bg-emerald-100 text-emerald-700"
															: "bg-zinc-100 text-zinc-700"
												}`}
											>
												{progress.total === 0
													? "无问题"
													: hasRejected
														? "需重改"
														: done
															? "已完成"
															: `${progress.rectified}/${progress.total}`}
											</span>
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

	const assigneeData = issuesQuery.data;
	const issues: IssueDTO[] = assigneeData?.issues ?? [];

	return (
		<div className="min-h-dvh bg-[#f4f5f7] pb-28">
			{/* 顶部常驻当前身份栏，防止误选同事名字 */}
			<header className="sticky top-0 z-20 border-b border-zinc-200/90 bg-white/95 backdrop-blur-xs">
				<div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
					<div className="min-w-0">
						<p className="truncate text-xs text-zinc-500">{meta.title}</p>
						<div className="flex items-center gap-2">
							<span className="truncate text-sm font-semibold text-zinc-900">
								当前身份：{assigneeData?.assignee.display_name ?? "加载中..."}
							</span>
						</div>
					</div>
					<button
						type="button"
						onClick={() => {
							setSelectedAssigneeId(null);
							setDrafts({});
						}}
						className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
					>
						<ArrowLeftRight className="size-3.5" />
						切换姓名
					</button>
				</div>
				{assigneeData && (
					<div className="mx-auto max-w-lg px-4 pb-2.5">
						<div className="flex items-center justify-between text-xs text-zinc-600">
							<span>
								整改进度：{assigneeData.progress.rectified} /{" "}
								{assigneeData.progress.total}
							</span>
							<span className="font-semibold text-zinc-900">
								{assigneeData.progress.completion_rate}%
							</span>
						</div>
						<div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
							<div
								className="h-full rounded-full bg-emerald-500 transition-all duration-300"
								style={{ width: `${assigneeData.progress.completion_rate}%` }}
							/>
						</div>
					</div>
				)}
			</header>

			<main className="mx-auto max-w-lg space-y-4 px-4 pt-4">
				{isClosed && (
					<div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
						<Lock className="mt-0.5 size-4 shrink-0" />
						<div>
							<p className="font-medium">该表单已关闭收集</p>
							<p className="mt-0.5 text-xs text-amber-800">
								当前仅支持查看历史提交记录，不可再修改或上传照片。
							</p>
						</div>
					</div>
				)}

				{issuesQuery.isLoading ? (
					<div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
						<Spinner size="sm" />
						正在加载你的待整改问题...
					</div>
				) : issues.length === 0 ? (
					<div className="rounded-2xl border border-zinc-200 bg-white px-5 py-12 text-center">
						<CheckCircle2 className="mx-auto size-10 text-emerald-500" />
						<p className="mt-3 text-base font-medium text-zinc-900">
							目前名下暂无待整改问题
						</p>
						<p className="mt-1 text-xs text-zinc-500">
							若管理员后续追加新问题，刷新此页面即可查看。
						</p>
					</div>
				) : (
					issues.map((iss, index) => {
						const draft = drafts[iss.id] ?? { note: "", photos: [], dirty: false };
						const isRejected = iss.status === "rejected";
						const isRectified = iss.status === "rectified";

						return (
							<article
								key={iss.id}
								className={`overflow-hidden rounded-2xl border bg-white shadow-2xs ${
									isRejected
										? "border-red-300 ring-1 ring-red-200"
										: "border-zinc-200/90"
								}`}
							>
								<div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
									<span className="text-xs font-semibold text-zinc-500">
										问题 #{index + 1}
									</span>
									<IssueStatusBadge status={iss.status} />
								</div>

								<div className="space-y-4 p-4">
									{isRejected && (
										<div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
											<AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
											<div>
												<p className="font-semibold text-red-900">
													管理员已退回，请重新整改
												</p>
												{iss.rectification?.rejected_reason && (
													<p className="mt-0.5 leading-relaxed">
														退回原因：
														{iss.rectification.rejected_reason}
													</p>
												)}
											</div>
										</div>
									)}

									{iss.description && (
										<p className="whitespace-pre-wrap text-sm leading-relaxed font-medium text-zinc-900">
											{iss.description}
										</p>
									)}

									{iss.original_photos.length > 0 && (
										<div className="space-y-1.5">
											<p className="text-xs font-medium text-zinc-500">
												问题现场原图（点击查看大图）
											</p>
											<div className="grid grid-cols-3 gap-2">
												{iss.original_photos.map((photo, pIdx) => (
													<button
														key={photo.media_id}
														type="button"
														onClick={() =>
															setLightbox({
																images: iss.original_photos.map(
																	(x, i) => ({
																		url: x.full_url,
																		alt: `问题原图 ${i + 1}`,
																	}),
																),
																index: pIdx,
															})
														}
														className="aspect-square overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100"
													>
														<img
															src={photo.thumb_url}
															alt={`问题原图 ${pIdx + 1}`}
															className="size-full object-cover"
															loading="lazy"
														/>
													</button>
												))}
											</div>
										</div>
									)}

									<div className="space-y-3 border-t border-dashed border-zinc-200 pt-3.5">
										<div className="flex items-center justify-between">
											<p className="text-xs font-semibold text-zinc-800">
												整改后照片{" "}
												{!isClosed && (
													<span className="text-red-500">*</span>
												)}
											</p>
											{iss.rectification?.submitted_at && (
												<span className="text-[11px] text-zinc-400">
													提交于{" "}
													{formatDateTime(iss.rectification.submitted_at)}
												</span>
											)}
										</div>

										<MobilePhotoUploader
											uploadUrl={`/api/v1/public/forms/${token}/media`}
											value={draft.photos}
											onChange={(nextPhotos) =>
												updateDraft(iss.id, (prev) => ({
													...prev,
													photos: nextPhotos,
													dirty: true,
												}))
											}
											maxCount={9}
											disabled={isClosed || submitMutation.isPending}
											compact
										/>

										<div className="space-y-1">
											<label
												htmlFor={`note-${iss.id}`}
												className="block text-xs font-medium text-zinc-600"
											>
												整改说明
												{meta.require_rectification_note
													? "（必填）"
													: "（可选）"}
											</label>
											<TextArea
												id={`note-${iss.id}`}
												fullWidth
												rows={2}
												disabled={isClosed || submitMutation.isPending}
												placeholder="简要说明已采取的整改措施..."
												value={draft.note}
												onChange={(e) =>
													updateDraft(iss.id, (prev) => ({
														...prev,
														note: e.target.value,
														dirty: true,
													}))
												}
											/>
										</div>

										{!isClosed && (
											<div className="flex items-center justify-between gap-2 pt-1">
												<span className="text-xs text-zinc-400">
													{draft.dirty
														? "有未保存更改"
														: isRectified
															? "已同步给管理员"
															: "拍照后点击提交"}
												</span>
												<Button
													size="sm"
													variant={
														draft.dirty || !isRectified
															? "primary"
															: "secondary"
													}
													isDisabled={submitMutation.isPending}
													onPress={() => void validateAndSubmit([iss.id])}
												>
													<Send className="size-3.5" />
													{isRectified
														? "更新整改"
														: isRejected
															? "重新提交"
															: "提交整改"}
												</Button>
											</div>
										)}
									</div>
								</div>
							</article>
						);
					})
				)}
			</main>

			{/* 移动端底部吸底批量提交栏：编辑多条时一键提交全部 */}
			{!isClosed && dirtyIssueIds.length > 0 && (
				<div className="safe-bottom fixed right-0 bottom-0 left-0 z-30 border-t border-zinc-200 bg-white/95 px-4 pt-3 backdrop-blur-xs">
					<div className="mx-auto flex max-w-lg items-center justify-between gap-3">
						<span className="text-xs font-medium text-zinc-600">
							已编辑 <strong className="text-zinc-900">{dirtyIssueIds.length}</strong>{" "}
							条问题
						</span>
						<Button
							variant="primary"
							size="md"
							isDisabled={submitMutation.isPending}
							onPress={() => void validateAndSubmit(dirtyIssueIds)}
						>
							<Send className="size-4" />
							{submitMutation.isPending
								? "正在提交..."
								: `一键提交全部（${dirtyIssueIds.length} 条）`}
						</Button>
					</div>
				</div>
			)}

			<PhotoLightbox
				images={lightbox.images}
				index={lightbox.index}
				onChange={(idx) => setLightbox((prev) => ({ ...prev, index: idx }))}
			/>
		</div>
	);
}

function PasscodeGate({ token, meta }: { token: string; meta: PublicFormMetaDTO }) {
	const unlock = useUnlockPublicForm(token);
	const form = useForm({
		defaultValues: { passcode: "" },
		validators: { onSubmit: passcodeSchema },
		onSubmit: async ({ value }) => {
			try {
				await unlock.mutateAsync(value.passcode);
				toast.success("验证通过");
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "访问口令错误");
			}
		},
	});

	return (
		<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-4">
			<div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs">
				<div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
					<KeyRound className="size-5" />
				</div>
				<h1 className="text-lg font-semibold text-zinc-900">{meta.title}</h1>
				<p className="mt-1 text-xs text-zinc-500">
					该整改表单已开启访问口令保护，请输入口令进入。
				</p>

				<form
					className="mt-5 space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<form.Field name="passcode">
						{(field) => (
							<div className="space-y-1.5">
								<label
									htmlFor="share-passcode"
									className="block text-sm font-medium text-zinc-800"
								>
									访问口令
								</label>
								<Input
									id="share-passcode"
									fullWidth
									autoFocus
									placeholder="请输入管理员提供的口令"
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
								{field.state.meta.errors[0] && (
									<p className="text-xs text-red-600">
										{typeof field.state.meta.errors[0] === "string"
											? field.state.meta.errors[0]
											: field.state.meta.errors[0]?.message}
									</p>
								)}
							</div>
						)}
					</form.Field>

					<Button type="submit" variant="primary" fullWidth isDisabled={unlock.isPending}>
						{unlock.isPending ? "验证中..." : "进入填报"}
					</Button>
				</form>
			</div>
		</div>
	);
}
