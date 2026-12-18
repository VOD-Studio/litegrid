import {
	getIssueDisplayTitle,
	type IssueDTO,
	type TaskProgressLogDTO,
} from "@entities/form/model/types";
import {
	calcDurationDays,
	computeTaskAlert,
	extractISODate,
	getTaskProgressPct,
	type TaskAlertLevel,
} from "@entities/project/model/deadline";
import { cn } from "@shared/lib/cn";
import { formatDateTime } from "@shared/lib/date";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { ArrowRightLeft, Check, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const ALERT_BADGE: Record<TaskAlertLevel, string> = {
	overdue: "bg-st-rej-soft text-st-rej-fg border border-rose-200",
	red: "bg-st-rej-soft text-rose-700 border border-rose-200",
	yellow: "bg-st-part-soft text-st-part-fg border border-amber-200",
	completed: "bg-st-ok-soft text-st-ok-fg border border-emerald-200",
	normal: "bg-brand-soft text-brand-deep border border-indigo-200",
};

export interface TaskProgressDrawerProps {
	task: IssueDTO | null;
	open: boolean;
	onClose: () => void;
	viewerRole: "admin" | "member";
	uploadUrl: string;
	maxPhotos?: number;
	projectWarnDays?: number;
	projectUrgentDays?: number;
	logs: TaskProgressLogDTO[];
	logsLoading?: boolean;
	submittingProgress?: boolean;
	/** 成员或管理员：填报任务进度回调 */
	onSubmitProgress?: (pct: number, note: string, photoIds: string[]) => Promise<void>;
	/** 管理员或成员自建任务：编辑/删除 */
	onEdit?: (task: IssueDTO) => void;
	onDelete?: (task: IssueDTO) => void;
	/** 管理员：单个任务快捷转派 */
	onReassign?: (task: IssueDTO) => void;
	/** 管理员：复核通过与驳回 */
	onApprove?: (task: IssueDTO) => Promise<void>;
	onReject?: (task: IssueDTO, reason: string, rollbackPct?: number) => Promise<void>;
}

/**
 * 任务详情与进度填报抽屉（桌面右侧滑出 / 移动端底部弹出）：
 * - 管理员与普通用户均可直接填报工作进度（百分比滑块 + 手填 + 现场照片 + 说明）；
 * - 管理员额外提供快捷「转派」「编辑」「删除」「复核通过」「驳回重报」操作；
 * - 历史记录清晰区分进度填报与任务转派审计日志。
 */
export function TaskProgressDrawer({
	task,
	open,
	onClose,
	viewerRole,
	uploadUrl,
	maxPhotos = 6,
	projectWarnDays = 5,
	projectUrgentDays = 2,
	logs,
	logsLoading = false,
	submittingProgress = false,
	onSubmitProgress,
	onEdit,
	onDelete,
	onReassign,
	onApprove,
	onReject,
}: TaskProgressDrawerProps) {
	const [isMobile, setIsMobile] = useState(
		typeof window !== "undefined" ? window.innerWidth < 768 : false,
	);
	const [draftPct, setDraftPct] = useState(0);
	const [draftNote, setDraftNote] = useState("");
	const [draftPhotos, setDraftPhotos] = useState<UploadedPhotoItem[]>([]);
	const [rejectOpen, setRejectOpen] = useState(false);
	const [rejectReason, setRejectReason] = useState("");
	const [lightbox, setLightbox] = useState<{
		photos: Array<{ thumbUrl: string; fullUrl: string }>;
		index: number;
	} | null>(null);

	useEffect(() => {
		const onResize = () => setIsMobile(window.innerWidth < 768);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	useEffect(() => {
		if (!task) return;
		setDraftPct(getTaskProgressPct(task));
		setDraftNote("");
		setDraftPhotos([]);
		setRejectOpen(false);
		setRejectReason("");
	}, [task]);

	if (!task) {
		return (
			<Sheet
				open={false}
				onClose={onClose}
				ariaLabel="任务详情"
				side={isMobile ? "bottom" : "right"}
			>
				{null}
			</Sheet>
		);
	}

	const pct = getTaskProgressPct(task);
	const alert = computeTaskAlert(task, projectWarnDays, projectUrgentDays);
	const startISO = extractISODate(task.start_at) || extractISODate(task.created_at);
	const dueISO = extractISODate(task.due_at);
	const duration = startISO && dueISO ? calcDurationDays(startISO, dueISO) : null;
	const isMemberSelfTask = viewerRole === "member" && task.created_by_role === "member";
	const uploading = draftPhotos.some((p) => p.status === "uploading");

	const handleSubmitProgress = async () => {
		if (!onSubmitProgress) return;
		if (uploading) {
			toast.error("照片仍在上传中，请稍候");
			return;
		}
		const photoIds = draftPhotos
			.filter((p) => p.status === "done" && p.mediaId)
			.map((p) => p.mediaId as string);
		if (draftPct === pct && !draftNote.trim() && photoIds.length === 0) {
			toast.error("请调整进度百分比、填写进展说明或上传照片后再提交");
			return;
		}
		try {
			await onSubmitProgress(draftPct, draftNote.trim(), photoIds);
			setDraftNote("");
			setDraftPhotos([]);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交进度失败");
		}
	};

	const warnDays = task.warn_days_before ?? task.effective_warn_days ?? projectWarnDays;
	const urgentDays = task.urgent_days_before ?? task.effective_urgent_days ?? projectUrgentDays;
	const overridden = task.warn_days_before != null || task.urgent_days_before != null;

	return (
		<>
			<Sheet
				open={open}
				onClose={onClose}
				ariaLabel={`任务详情：${getIssueDisplayTitle(task)}`}
				side={isMobile ? "bottom" : "right"}
				width={540}
				className="bg-white"
			>
				{/* 头部 */}
				<div className="shrink-0 border-b border-border px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4">
					{isMobile && (
						<div
							className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-slate-300"
							aria-hidden="true"
						/>
					)}
					<div className="flex items-start justify-between gap-3">
						<div className="min-w-0 space-y-1.5">
							<div className="flex flex-wrap items-center gap-1.5">
								<span
									className={cn(
										"rounded-md px-2 py-0.5 text-xs font-medium",
										ALERT_BADGE[alert.level],
									)}
								>
									{alert.label}
								</span>
								<span className="rounded-md border border-border bg-paper px-2 py-0.5 text-xs text-muted">
									{task.created_by_role === "member" ? "成员自建" : "管理员指派"}
								</span>
							</div>
							<h2 className="font-display text-base leading-snug font-bold text-foreground sm:text-lg">
								{getIssueDisplayTitle(task)}
							</h2>
						</div>
						<button
							type="button"
							onClick={onClose}
							aria-label="关闭"
							className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-muted hover:bg-paper-2 hover:text-foreground"
						>
							<X className="size-4" />
						</button>
					</div>
				</div>

				{/* 滚动内容 */}
				<ScrollArea
					className="flex-1 bg-background"
					fadeColor="var(--background)"
					viewportClassName="px-4 py-4 sm:px-5 space-y-4 safe-bottom"
					aria-label="任务详情内容"
				>
					{/* 基础信息与图文说明 */}
					<div className="space-y-3 rounded-xl border border-border bg-white p-4 text-xs">
						<div className="grid grid-cols-2 gap-3">
							<div>
								<span className="text-muted">负责人</span>
								<div className="mt-1 font-semibold text-foreground">
									{task.assignee_name || "暂未指派"}
									{task.assignee_label ? `（${task.assignee_label}）` : ""}
								</div>
							</div>
							<div>
								<span className="text-muted">计划起止时间</span>
								<div className="num mt-1 font-semibold text-foreground">
									{startISO || "未设"} ~ {dueISO || "未设"}
									{duration ? `（${duration}天）` : ""}
								</div>
							</div>
							{viewerRole === "admin" && (
								<div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
									<span className="text-muted">截止提醒规则</span>
									<span className="num font-semibold text-foreground">
										前 {warnDays} 天黄 / 前 {urgentDays} 天红
										{overridden ? "（单任务独立设置）" : "（继承项目默认）"}
									</span>
								</div>
							)}
						</div>

						<div className="space-y-2 border-t border-border pt-2.5">
							<div className="font-medium text-muted">
								任务说明（文本 / 参考图片）
							</div>
							<p className="leading-relaxed whitespace-pre-wrap text-foreground">
								{task.description?.trim() || "无附加文字说明"}
							</p>
							{task.original_photos.length > 0 && (
								<div className="grid grid-cols-3 gap-2 pt-1">
									{task.original_photos.map((p, i) => (
										<button
											key={p.media_id}
											type="button"
											onClick={() =>
												setLightbox({
													photos: task.original_photos.map((x) => ({
														thumbUrl: x.thumb_url,
														fullUrl: x.full_url,
													})),
													index: i,
												})
											}
											className="aspect-[4/3] overflow-hidden rounded-lg border border-border bg-paper-2"
										>
											<img
												src={p.thumb_url}
												alt=""
												className="size-full object-cover"
											/>
										</button>
									))}
								</div>
							)}
						</div>
					</div>

					{/* 驳回提示 */}
					{task.status === "rejected" && (
						<div className="rounded-xl border border-rose-200 bg-st-rej-soft px-4 py-3 text-xs text-st-rej-fg">
							<div className="font-semibold">
								管理员已驳回，请补充进度或照片后重新提交
							</div>
							<p className="mt-1">
								{task.rectification?.rejected_reason ||
									"请补充清晰现场照片并确认进度"}
							</p>
						</div>
					)}

					{/* 管理员操作区 */}
					{viewerRole === "admin" && (
						<div className="space-y-3 rounded-xl border border-border bg-white p-4">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-xs font-bold text-foreground">
									管理员操作
								</span>
								<div className="flex flex-wrap items-center gap-1.5">
									{onReassign && (
										<button
											type="button"
											onClick={() => onReassign(task)}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
										>
											<ArrowRightLeft className="size-3.5" />
											转派
										</button>
									)}
									{onEdit && (
										<button
											type="button"
											onClick={() => onEdit(task)}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-brand-soft px-2.5 text-xs font-medium whitespace-nowrap text-brand-deep hover:bg-indigo-100"
										>
											<Pencil className="size-3.5" />
											编辑
										</button>
									)}
									{onDelete && (
										<button
											type="button"
											onClick={() => onDelete(task)}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-st-rej-soft px-2.5 text-xs font-medium whitespace-nowrap text-st-rej-fg hover:bg-rose-100"
										>
											<Trash2 className="size-3.5" />
											删除
										</button>
									)}
								</div>
							</div>

							<div className="flex flex-wrap gap-2 border-t border-border pt-3">
								{onApprove && (
									<button
										type="button"
										onClick={() => void onApprove(task)}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-st-ok px-3 text-xs font-semibold whitespace-nowrap text-white hover:opacity-90"
									>
										<Check className="size-3.5" />
										{task.rectification?.reviewed_at
											? "已复核通过"
											: "复核通过"}
									</button>
								)}
								{onReject && (
									<button
										type="button"
										onClick={() => setRejectOpen((v) => !v)}
										className="h-8 rounded-lg border border-rose-200 bg-st-rej-soft px-3 text-xs font-semibold whitespace-nowrap text-st-rej-fg hover:bg-rose-100"
									>
										驳回重报
									</button>
								)}
							</div>

							{rejectOpen && onReject && (
								<div className="space-y-2 pt-1">
									<input
										type="text"
										value={rejectReason}
										onChange={(e) => setRejectReason(e.target.value)}
										placeholder="填写驳回原因（可选）…"
										className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand"
									/>
									<div className="flex justify-end gap-2">
										<button
											type="button"
											onClick={() => setRejectOpen(false)}
											className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs text-muted hover:bg-paper-2"
										>
											取消
										</button>
										<button
											type="button"
											onClick={async () => {
												await onReject(
													task,
													rejectReason.trim() ||
														"请补充清晰现场照片后重新提交",
													pct >= 100 ? 85 : undefined,
												);
												setRejectOpen(false);
												setRejectReason("");
											}}
											className="h-8 rounded-lg bg-st-rej px-3 text-xs font-semibold text-white"
										>
											确认驳回
										</button>
									</div>
								</div>
							)}
						</div>
					)}

					{/* 普通用户：仅本人自建任务可编辑起止时间与删除 */}
					{isMemberSelfTask && (onEdit || onDelete) && (
						<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-brand-soft/60 px-3.5 py-2.5 text-xs">
							<span className="text-brand-deep">
								这是您自建的任务，可修改起止时间或删除
							</span>
							<div className="flex shrink-0 items-center gap-3">
								{onEdit && (
									<button
										type="button"
										onClick={() => onEdit(task)}
										className="font-semibold text-brand hover:underline"
									>
										编辑
									</button>
								)}
								{onDelete && (
									<button
										type="button"
										onClick={() => onDelete(task)}
										className="font-semibold text-st-rej-fg hover:underline"
									>
										删除
									</button>
								)}
							</div>
						</div>
					)}

					{/* 进度填报区（管理员与普通用户均可填报任务进度） */}
					{onSubmitProgress && (
						<div className="space-y-3.5 rounded-xl border border-indigo-200 bg-white p-4">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<h3 className="text-sm font-bold text-foreground">
									{viewerRole === "admin"
										? "填报 / 更新任务进度"
										: "填报工作进度"}
								</h3>
								<span className="text-xs text-muted">滑动或手动输入百分比</span>
							</div>

							<div className="space-y-2.5">
								<div className="flex items-center gap-3">
									<input
										type="range"
										min={0}
										max={100}
										step={1}
										aria-label="完成进度百分比滑动条"
										value={draftPct}
										onChange={(e) => setDraftPct(Number(e.target.value))}
										className="h-2 flex-1 cursor-pointer accent-brand"
									/>
									<div className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5">
										<input
											type="number"
											min={0}
											max={100}
											aria-label="手动填写完成进度百分比"
											value={draftPct}
											onChange={(e) => {
												const raw = Number.parseInt(e.target.value, 10);
												setDraftPct(
													Number.isNaN(raw)
														? 0
														: Math.max(0, Math.min(100, raw)),
												);
											}}
											className="num w-11 bg-transparent text-right text-sm font-bold text-foreground outline-none"
										/>
										<span className="text-xs font-semibold text-muted">%</span>
									</div>
								</div>
								<div className="flex flex-wrap items-center gap-1.5">
									{[0, 25, 50, 75, 100].map((v) => (
										<button
											key={v}
											type="button"
											onClick={() => setDraftPct(v)}
											className={cn(
												"num rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
												draftPct === v
													? "bg-brand text-white"
													: "border border-slate-300 bg-white text-muted hover:text-foreground",
											)}
										>
											{v}%
										</button>
									))}
								</div>
							</div>

							<div className="space-y-1.5">
								<div className="flex items-center justify-between text-xs">
									<span className="font-semibold text-foreground">
										上传现场照片（选填）
									</span>
									<span className="num text-muted">
										{draftPhotos.length} / {maxPhotos}
									</span>
								</div>
								<MobilePhotoUploader
									uploadUrl={uploadUrl}
									value={draftPhotos}
									onChange={setDraftPhotos}
									maxCount={maxPhotos}
									squareTiles
									disabled={submittingProgress}
								/>
							</div>

							<div className="space-y-1.5">
								<label className="block text-xs font-semibold text-foreground">
									工作进度说明
									<textarea
										rows={2}
										value={draftNote}
										onChange={(e) => setDraftNote(e.target.value)}
										placeholder="填写本次完成的工作内容、遇到的问题或下一步安排…"
										className="mt-1.5 w-full resize-none rounded-lg border border-slate-300 bg-white p-2.5 text-xs font-normal text-foreground outline-none focus:border-brand"
									/>
								</label>
							</div>

							<button
								type="button"
								disabled={submittingProgress || uploading}
								onClick={() => void handleSubmitProgress()}
								className="h-10 w-full rounded-lg bg-brand text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50"
							>
								{submittingProgress
									? "正在提交…"
									: uploading
										? "照片上传中…"
										: `提交工作进度（更新至 ${draftPct}%）`}
							</button>
						</div>
					)}

					{/* 历史进度与转派审计时间线 */}
					<div className="space-y-2.5">
						<h3 className="text-xs font-bold text-foreground">
							历史进度与操作记录（{logs.length}）
						</h3>
						{logsLoading && <div className="text-xs text-muted">正在加载历史记录…</div>}
						{!logsLoading && logs.length === 0 && (
							<div className="rounded-xl border border-border bg-white px-4 py-5 text-center text-xs text-muted">
								暂未有进度填报或转派记录
							</div>
						)}
						{!logsLoading && logs.length > 0 && (
							<div className="space-y-2">
								{logs.map((l) => {
									const isReassign = l.note.startsWith("【任务转派】");
									return (
										<div
											key={l.id}
											className="space-y-2 rounded-xl border border-border bg-white p-3 text-xs"
										>
											<div className="flex flex-wrap items-center gap-2">
												<span className="font-semibold text-foreground">
													{l.actor_name || "成员"}
												</span>
												{isReassign ? (
													<span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
														任务转派
													</span>
												) : (
													<span className="num rounded bg-brand-soft px-2 py-0.5 font-bold text-brand-deep">
														{l.prev_progress_pct}% → {l.progress_pct}%
													</span>
												)}
												<span className="num ml-auto text-[11px] text-muted">
													{formatDateTime(l.created_at)}
												</span>
											</div>
											{l.note && (
												<p className="leading-relaxed text-ink-2">
													{l.note}
												</p>
											)}
											{l.photos.length > 0 && (
												<div className="grid grid-cols-3 gap-1.5">
													{l.photos.map((p, idx) => (
														<button
															key={p.media_id}
															type="button"
															onClick={() =>
																setLightbox({
																	photos: l.photos.map((x) => ({
																		thumbUrl: x.thumb_url,
																		fullUrl: x.full_url,
																	})),
																	index: idx,
																})
															}
															className="aspect-[4/3] overflow-hidden rounded-lg border border-border bg-paper-2"
														>
															<img
																src={p.thumb_url}
																alt=""
																className="size-full object-cover"
															/>
														</button>
													))}
												</div>
											)}
										</div>
									);
								})}
							</div>
						)}
					</div>
				</ScrollArea>
			</Sheet>

			<PhotoLightbox
				groups={lightbox ? [{ label: "任务图片", photos: lightbox.photos }] : []}
				target={lightbox ? { group: 0, index: lightbox.index } : null}
				onTargetChange={(next) =>
					setLightbox((prev) => (next && prev ? { ...prev, index: next.index } : null))
				}
				title={task ? getIssueDisplayTitle(task) : undefined}
			/>
		</>
	);
}
