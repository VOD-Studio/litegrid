import { useConfirmReview, useSetIssueDue, useUndoReview } from "@entities/form/api/review-api";
import { getDueInfo } from "@entities/form/model/due";
import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { DueBadge } from "@entities/form/ui/DueBadge";
import { IssuePhotos } from "@entities/form/ui/IssuePhotos";
import { composeRejectReason, RejectComposer } from "@entities/form/ui/RejectComposer";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { ScrollArea } from "@shared/ui/ScrollArea";
import {
	ArrowRight,
	Check,
	ChevronDown,
	ChevronUp,
	Download,
	Pencil,
	Trash2,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRejectIssue } from "../api/forms-api";

const DAY = 86_400_000;
/** 「延期 3 天」：从当前期限与现在两者较晚的时刻起算 */
const POSTPONE_DAYS = 3;

function formatDueDate(iso: string): string {
	const d = new Date(iso);
	return `${d.getMonth() + 1}/${d.getDate()} 周${"日一二三四五六"[d.getDay()]}`;
}

export interface IssuePeekProps {
	formId: string;
	issue: IssueDTO;
	position: number;
	total: number;
	onPrev: () => void;
	onNext: () => void;
	onClose: () => void;
	onEdit: () => void;
	onDelete: () => void;
	onDownload: () => void;
}

/**
 * 复核侧滑面板：整改前后拖动对比（可分别挑选对比的照片）、整改说明、期限与延期、
 * 行内驳回（常用原因 + 补充说明）；待复核的提交可直接「通过」（可撤销），否则上一条 / 下一条快速切换。
 */
export function IssuePeek({
	formId,
	issue,
	position,
	total,
	onPrev,
	onNext,
	onClose,
	onEdit,
	onDelete,
	onDownload,
}: IssuePeekProps) {
	const [rejectOpen, setRejectOpen] = useState(false);
	const [reasons, setReasons] = useState<string[]>([]);
	const [note, setNote] = useState("");
	const reject = useRejectIssue(formId);
	const confirm = useConfirmReview();
	const undo = useUndoReview();
	const setDue = useSetIssueDue();

	// biome-ignore lint/correctness/useExhaustiveDependencies: 切换问题时重置选择与驳回草稿
	useEffect(() => {
		setRejectOpen(false);
		setReasons([]);
		setNote("");
	}, [issue.id]);

	const submitted = issue.status === "rectified" || issue.status === "partial";
	const timeLabel = issue.status === "rejected" ? "驳回于" : submitted ? "提交于" : "下发于";
	const timeValue =
		issue.status === "rejected"
			? issue.rectification?.rejected_at
			: submitted
				? issue.rectification?.submitted_at
				: issue.created_at;

	const awaitingReview =
		submitted &&
		Boolean(issue.rectification?.submitted_at) &&
		!issue.rectification?.reviewed_at;
	const due = getDueInfo(issue.due_at, issue.status);

	const approve = async () => {
		const target = { formId, issueId: issue.id };
		const title = getIssueDisplayTitle(issue);
		try {
			await confirm.mutateAsync(target);
			toast.success(`已通过「${title}」`, {
				duration: 5000,
				action: { label: "撤销", onClick: () => undo.mutate(target) },
			});
			onNext();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "确认失败");
		}
	};

	const postpone = async () => {
		if (!issue.due_at) return;
		const base = Math.max(new Date(issue.due_at).getTime(), Date.now());
		const next = new Date(base + POSTPONE_DAYS * DAY).toISOString();
		try {
			await setDue.mutateAsync({ formId, issueId: issue.id, dueAt: next });
			toast.success(
				`已延期到 ${formatDueDate(next)}，${issue.assignee_name || "责任人"}会看到新的期限`,
			);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "延期失败");
		}
	};

	const confirmReject = async () => {
		const reason = composeRejectReason(reasons, note);
		try {
			await reject.mutateAsync({ issueId: issue.id, reason });
			toast.success(`已驳回，${issue.assignee_name || "责任人"} 会在填报页看到原因`);
			setRejectOpen(false);
			onNext();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "驳回失败");
		}
	};

	return (
		<aside aria-label="问题详情" className="flex h-full flex-col">
			<div className="flex h-[52px] shrink-0 items-center gap-1 pr-3 pl-[22px]">
				<button
					type="button"
					onClick={onEdit}
					aria-label="编辑问题"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
				>
					<Pencil className="size-4" />
				</button>
				<button
					type="button"
					onClick={onDelete}
					aria-label="删除问题"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-st-rej-soft hover:text-st-rej-fg"
				>
					<Trash2 className="size-4" />
				</button>
				<button
					type="button"
					onClick={onDownload}
					aria-label="下载本题照片"
					title="下载本题照片"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
				>
					<Download className="size-4" />
				</button>
				<span className="flex-1" />
				<span className="num mr-1.5 min-w-[52px] text-right text-[13px] text-muted">
					{position} / {total}
				</span>
				<button
					type="button"
					onClick={onPrev}
					aria-label="上一条"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
				>
					<ChevronUp className="size-[17px]" />
				</button>
				<button
					type="button"
					onClick={onNext}
					aria-label="下一条"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
				>
					<ChevronDown className="size-[17px]" />
				</button>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭详情"
					className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
				>
					<X className="size-[17px]" />
				</button>
			</div>

			<ScrollArea className="flex-1" viewportClassName="p-0" aria-label="问题详情内容">
				{/* 换问题时原地替换内容：不重播进场动画，照片先显示缩略图再换原图 */}
				<div className="px-6 pt-0.5 pb-6">
					<h2 className="font-display text-[21px] leading-[1.45] font-semibold">
						{getIssueDisplayTitle(issue)}
					</h2>
					{issue.title.trim() && issue.description.trim() && (
						<p className="mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-muted">
							{issue.description}
						</p>
					)}

					<dl className="mt-3 grid grid-cols-[84px_1fr] items-center gap-y-1.5 text-[13.5px]">
						<dt className="text-muted">状态</dt>
						<dd>
							<IssueStatusBadge status={issue.status} />
						</dd>
						<dt className="text-muted">责任人</dt>
						<dd className="flex items-center gap-2">
							{issue.assignee_id ? (
								<>
									<span className="font-num flex size-[22px] items-center justify-center rounded-full bg-mist-2 text-[11px] font-semibold text-ink-2">
										{issue.assignee_name.slice(0, 1)}
									</span>
									{issue.assignee_name}
									<span className="text-muted">{issue.assignee_label}</span>
								</>
							) : (
								<span className="text-muted">待认领</span>
							)}
						</dd>
						<dt className="text-muted">{timeLabel}</dt>
						<dd title={formatDateTime(timeValue)}>{formatRelativeTime(timeValue)}</dd>
						{submitted && (
							<>
								<dt className="text-muted">复核</dt>
								<dd
									className={
										awaitingReview ? "font-medium text-brand" : "text-muted"
									}
								>
									{awaitingReview
										? "待复核"
										: `已确认 · ${formatRelativeTime(issue.rectification?.reviewed_at)}`}
								</dd>
							</>
						)}
						{issue.due_at && issue.status !== "rectified" && (
							<>
								<dt className="text-muted">整改期限</dt>
								<dd className="flex min-h-8 items-center gap-2">
									<span className="num" title={formatDateTime(issue.due_at)}>
										{formatDueDate(issue.due_at)}
									</span>
									<DueBadge info={due} />
									{issue.due_overridden && (
										<span className="text-xs text-muted">已单独延期</span>
									)}
									<button
										type="button"
										disabled={setDue.isPending}
										onClick={() => void postpone()}
										className="ml-auto h-7 rounded-lg px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-paper-2 disabled:opacity-50"
									>
										延期 {POSTPONE_DAYS} 天
									</button>
								</dd>
							</>
						)}
					</dl>

					<div className="mt-4">
						<IssuePhotos issue={issue} />
					</div>

					{issue.rectification?.note && (
						<div className="mt-[18px] rounded-xl bg-paper px-4 py-3.5">
							<div className="text-[12.5px] text-muted">
								{issue.assignee_name || "责任人"} 的说明
							</div>
							<p className="mt-1 leading-relaxed whitespace-pre-wrap">
								{issue.rectification.note}
							</p>
						</div>
					)}
					{issue.status === "rejected" && (
						<div className="mt-3 rounded-xl bg-st-rej-soft px-4 py-3.5 leading-relaxed text-[#8a2219]">
							<div className="text-[12.5px] opacity-80">驳回原因</div>
							{issue.rectification?.rejected_reason || "未填写原因"}
						</div>
					)}
				</div>
			</ScrollArea>

			<div className="shrink-0 bg-white px-[18px] pt-3.5 pb-4">
				{submitted && (
					<RejectComposer
						open={rejectOpen}
						reasons={reasons}
						onReasonsChange={setReasons}
						note={note}
						onNoteChange={setNote}
						assigneeName={issue.assignee_name}
					/>
				)}
				<div className="flex items-center gap-2">
					{submitted &&
						(rejectOpen ? (
							<>
								<button
									type="button"
									onClick={() => setRejectOpen(false)}
									className="h-9 rounded-[10px] px-3.5 font-medium text-ink-2 hover:bg-paper-2"
								>
									取消
								</button>
								<button
									type="button"
									disabled={reject.isPending || (!reasons.length && !note.trim())}
									onClick={() => void confirmReject()}
									className="h-9 w-[104px] rounded-[10px] bg-st-rej font-medium text-white transition-colors hover:bg-st-rej-fg disabled:opacity-50"
								>
									{reject.isPending ? "驳回中…" : "确认驳回"}
								</button>
							</>
						) : (
							<button
								type="button"
								onClick={() => setRejectOpen(true)}
								className="h-9 rounded-[10px] bg-st-rej-soft px-4 font-medium text-st-rej-fg transition-colors hover:bg-[#f8d7d3]"
							>
								驳回
							</button>
						))}
					<span className="flex-1" />
					{awaitingReview ? (
						<>
							<button
								type="button"
								onClick={onNext}
								className="h-9 rounded-[10px] px-3.5 font-medium text-ink-2 hover:bg-paper-2"
							>
								稍后再看
							</button>
							<button
								type="button"
								disabled={confirm.isPending}
								onClick={() => void approve()}
								className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-brand px-4 font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.97] disabled:opacity-60"
							>
								<Check className="size-4" />
								{issue.status === "partial" ? "确认进度" : "通过"}
							</button>
						</>
					) : (
						<button
							type="button"
							onClick={onNext}
							className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-brand px-4 font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.97]"
						>
							下一条
							<ArrowRight className="size-4" />
						</button>
					)}
				</div>
			</div>
		</aside>
	);
}
