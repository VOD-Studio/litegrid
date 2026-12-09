import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { cn } from "@shared/lib/cn";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { CompareSlider } from "@shared/ui/CompareSlider";
import {
	ArrowRight,
	ChevronDown,
	ChevronUp,
	Download,
	ImageOff,
	Pencil,
	Trash2,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRejectIssue } from "../api/forms-api";

const REASONS = ["照片看不清", "没拍到问题位置", "整改不彻底", "需要补充说明"];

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
	onOpenPhotos: (urls: string[], index: number) => void;
}

/**
 * 复核侧滑面板：整改前后拖动对比（可分别挑选对比的照片）、整改说明、
 * 行内驳回（常用原因 + 补充说明），以及上一条 / 下一条快速切换。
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
	onOpenPhotos,
}: IssuePeekProps) {
	const before = issue.original_photos;
	const after = issue.rectification?.photos ?? [];
	const [bi, setBi] = useState(0);
	const [ai, setAi] = useState(0);
	const [rejectOpen, setRejectOpen] = useState(false);
	const [reasons, setReasons] = useState<string[]>([]);
	const [note, setNote] = useState("");
	const reject = useRejectIssue(formId);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 切换问题时重置选择与驳回草稿
	useEffect(() => {
		setBi(0);
		setAi(0);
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

	const confirmReject = async () => {
		const reason = [...reasons, note.trim()].filter(Boolean).join("；");
		try {
			await reject.mutateAsync({ issueId: issue.id, reason });
			toast.success(`已驳回，${issue.assignee_name || "责任人"} 会在填报页看到原因`);
			setRejectOpen(false);
			onNext();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "驳回失败");
		}
	};

	const beforeUrls = before.map((p) => p.full_url);
	const afterUrls = after.map((p) => p.full_url);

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

			<div className="min-h-0 flex-1 overflow-y-auto">
				<div key={issue.id} className="lg-rise px-6 pt-0.5 pb-6">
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
					</dl>

					<div className="mt-4">
						{before.length > 0 && after.length > 0 ? (
							<CompareSlider
								beforeUrl={before[bi]?.full_url ?? before[0].full_url}
								afterUrl={after[ai]?.full_url ?? after[0].full_url}
								sweepKey={`${issue.id}-${bi}-${ai}`}
								onOpenBefore={() => onOpenPhotos(beforeUrls, bi)}
								onOpenAfter={() => onOpenPhotos(afterUrls, ai)}
							/>
						) : before.length > 0 || after.length > 0 ? (
							<button
								type="button"
								onClick={() =>
									before.length
										? onOpenPhotos(beforeUrls, 0)
										: onOpenPhotos(afterUrls, 0)
								}
								className="relative block aspect-[4/3] w-full overflow-hidden rounded-xl bg-mist"
							>
								<img
									src={(before[0] ?? after[0]).full_url}
									alt={before.length ? "问题原图" : "整改后照片"}
									className="size-full object-cover"
								/>
								<span className="absolute top-3 left-3 flex h-6 items-center rounded-full bg-[rgba(15,27,45,0.55)] px-2.5 text-xs font-medium text-paper">
									{before.length ? "问题原图" : "整改后"}
								</span>
								{!submitted && (
									<span className="absolute bottom-4 left-1/2 flex h-8 -translate-x-1/2 items-center gap-2 rounded-full bg-[rgba(245,247,250,0.94)] px-3.5 text-[13px] font-medium whitespace-nowrap shadow-[var(--shadow-soft)]">
										{issue.status === "rejected"
											? "等待重新提交"
											: "等待责任人整改"}
									</span>
								)}
							</button>
						) : (
							<div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-xl bg-paper text-muted">
								<ImageOff className="size-6" />
								还没有照片
							</div>
						)}

						{(before.length > 1 || after.length > 0) && (
							<div className="mt-3.5 flex flex-col gap-2.5">
								{before.length > 0 && (
									<ThumbStrip
										label={after.length ? "整改前" : "原图"}
										urls={before.map((p) => p.thumb_url)}
										active={bi}
										onPick={setBi}
									/>
								)}
								{after.length > 0 && (
									<ThumbStrip
										label="整改后"
										urls={after.map((p) => p.thumb_url)}
										active={ai}
										onPick={setAi}
									/>
								)}
							</div>
						)}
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
			</div>

			<div className="shrink-0 bg-white px-[18px] pt-3.5 pb-4">
				{submitted && (
					<div className="lg-collapse" data-open={rejectOpen}>
						<div className="p-0.5">
							<div className="mb-2.5 font-medium">
								为什么驳回？
								<span className="text-[13px] font-normal text-muted">
									{" "}
									责任人会在手机上看到
								</span>
							</div>
							<div className="flex flex-wrap gap-1.5">
								{REASONS.map((r) => {
									const on = reasons.includes(r);
									return (
										<button
											key={r}
											type="button"
											aria-pressed={on}
											onClick={() =>
												setReasons((rs) =>
													on ? rs.filter((x) => x !== r) : [...rs, r],
												)
											}
											className={cn(
												"h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
												on
													? "bg-st-rej text-white"
													: "bg-paper-2 text-ink-2 hover:bg-mist",
											)}
										>
											{r}
										</button>
									);
								})}
							</div>
							<textarea
								value={note}
								onChange={(e) => setNote(e.target.value)}
								rows={2}
								placeholder="补充说明（选填）"
								aria-label="驳回补充说明"
								className="mt-2.5 mb-3 block w-full resize-none rounded-[10px] bg-paper-2 px-3 py-2.5 leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
							/>
						</div>
					</div>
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
					<button
						type="button"
						onClick={onNext}
						className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-brand px-4 font-medium text-white transition-colors hover:bg-brand-deep active:scale-[0.97]"
					>
						下一条
						<ArrowRight className="size-4" />
					</button>
				</div>
			</div>
		</aside>
	);
}

function ThumbStrip({
	label,
	urls,
	active,
	onPick,
}: {
	label: string;
	urls: string[];
	active: number;
	onPick: (i: number) => void;
}) {
	return (
		<div className="flex items-center gap-2">
			<span className="w-16 shrink-0 text-[12.5px] text-muted">
				{label} <span className="num">{urls.length}</span>
			</span>
			<div className="flex gap-2 overflow-x-auto">
				{urls.map((u, i) => (
					<button
						key={u}
						type="button"
						onClick={() => onPick(i)}
						aria-label={`用${label}第 ${i + 1} 张对比`}
						aria-pressed={i === active}
						className={cn(
							"h-[46px] w-[60px] shrink-0 overflow-hidden rounded-[9px] transition",
							i === active
								? "opacity-100 shadow-[0_0_0_2px_#fff,0_0_0_3.5px_var(--color-brand)]"
								: "opacity-60 hover:-translate-y-px hover:opacity-100",
						)}
					>
						<img src={u} alt="" className="size-full object-cover" />
					</button>
				))}
			</div>
		</div>
	);
}
