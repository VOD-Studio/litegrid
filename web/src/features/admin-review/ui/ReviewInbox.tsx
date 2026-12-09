import {
	useConfirmReview,
	useRejectReview,
	useReviewQueue,
	useUndoReview,
} from "@entities/form/api/review-api";
import { lateDays } from "@entities/form/model/due";
import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { LateBadge } from "@entities/form/ui/DueBadge";
import { IssuePhotos, issuePhotoUrls } from "@entities/form/ui/IssuePhotos";
import { composeRejectReason, RejectComposer } from "@entities/form/ui/RejectComposer";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { cn } from "@shared/lib/cn";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { LIST_HIGHLIGHT_ITEM, useListHighlight } from "@shared/ui/ListHighlight";
import { PageSkeleton } from "@shared/ui/Loading";
import { preloadImages } from "@shared/ui/ProgressiveImage";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, ChevronUp, Inbox } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

type StatusFilter = "all" | "rectified" | "partial";

function Kbd({ children, className }: { children: string; className?: string }) {
	return (
		<kbd
			className={cn(
				"inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] px-1 font-mono text-[10.5px]",
				className ?? "bg-white text-muted",
			)}
		>
			{children}
		</kbd>
	);
}

/**
 * 待复核收件箱：左侧按表单分组列出已提交、未确认的整改（最早提交在前），右侧逐条复核。
 * 通过 = 确认这次提交（可撤销），驳回 = 退回责任人；J / K 切换，A 通过，R 驳回。
 */
export function ReviewInbox() {
	const { data: queue = [], isLoading } = useReviewQueue();
	const confirm = useConfirmReview();
	const undo = useUndoReview();
	const reject = useRejectReview();

	const [formId, setFormId] = useState("all");
	const [status, setStatus] = useState<StatusFilter>("all");
	const [selId, setSelId] = useState<string | null>(null);
	const [hidden, setHidden] = useState<Record<string, boolean>>({});
	const [mode, setMode] = useState<"slide" | "side">("slide");
	const [rejectOpen, setRejectOpen] = useState(false);
	const [reasons, setReasons] = useState<string[]>([]);
	const [note, setNote] = useState("");
	const listRef = useListHighlight<HTMLDivElement>();

	const pool = queue.filter((i) => !hidden[i.id]);
	const forms = useMemo(() => {
		const map = new Map<string, { id: string; title: string; count: number }>();
		for (const i of pool) {
			const f = map.get(i.form_id) ?? {
				id: i.form_id,
				title: i.form_title ?? "未命名表单",
				count: 0,
			};
			f.count++;
			map.set(i.form_id, f);
		}
		return [...map.values()];
	}, [pool]);
	const inForm = pool.filter((i) => formId === "all" || i.form_id === formId);
	const list = inForm.filter((i) => status === "all" || i.status === status);
	const groups = forms
		.map((f) => ({ ...f, rows: list.filter((i) => i.form_id === f.id) }))
		.filter((g) => g.rows.length > 0);
	const order = groups.flatMap((g) => g.rows);
	const cur = order.find((i) => i.id === selId) ?? order[0] ?? null;
	const ci = cur ? order.indexOf(cur) : -1;

	// 换题时清空驳回草稿，并在当前图空闲后低优先级预取紧邻前后各 1 题（下一题优先）
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在当前题变化时执行
	useEffect(() => {
		setRejectOpen(false);
		setReasons([]);
		setNote("");
		if (ci < 0 || order.length < 2) return;
		const seen = new Set<string>([cur?.id ?? ""]);
		const near: IssueDTO[] = [];
		for (const d of [1, -1]) {
			const cand = order[ci + d];
			if (cand && !seen.has(cand.id)) {
				seen.add(cand.id);
				near.push(cand);
			}
		}
		return preloadImages(near.flatMap(issuePhotoUrls));
	}, [cur?.id]);

	const go = (d: number) => {
		if (!order.length) return;
		setSelId(order[(ci + d + order.length) % order.length].id);
	};

	const leave = (iss: IssueDTO) => {
		const next = order[ci + 1] ?? order[ci - 1] ?? null;
		setHidden((h) => ({ ...h, [iss.id]: true }));
		setSelId(next?.id ?? null);
	};
	const restore = (iss: IssueDTO) => {
		setHidden((h) => ({ ...h, [iss.id]: false }));
		setSelId(iss.id);
	};

	const approve = async () => {
		if (!cur || confirm.isPending) return;
		const iss = cur;
		leave(iss);
		try {
			await confirm.mutateAsync({ formId: iss.form_id, issueId: iss.id });
			toast.success(
				iss.status === "partial"
					? `已确认「${getIssueDisplayTitle(iss)}」的阶段进度，问题仍为部分整改`
					: `已通过「${getIssueDisplayTitle(iss)}」`,
				{
					duration: 5000,
					action: {
						label: "撤销",
						onClick: () => {
							restore(iss);
							undo.mutate(
								{ formId: iss.form_id, issueId: iss.id },
								{ onError: () => toast.error("撤销失败，请到表单里重新处理") },
							);
						},
					},
				},
			);
		} catch (err) {
			restore(iss);
			toast.error(err instanceof Error ? err.message : "确认失败");
		}
	};

	const confirmReject = async () => {
		if (!cur) return;
		const iss = cur;
		const reason = composeRejectReason(reasons, note);
		if (!reason) {
			toast("先选一个驳回原因");
			return;
		}
		leave(iss);
		try {
			await reject.mutateAsync({ formId: iss.form_id, issueId: iss.id, reason });
			toast.success(`已驳回，${iss.assignee_name || "责任人"} 会在填报页看到原因`);
		} catch (err) {
			restore(iss);
			toast.error(err instanceof Error ? err.message : "驳回失败");
		}
	};

	// 键盘：J / K 切换，A 通过，R 驳回；输入框里不拦截
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const el = e.target instanceof Element ? e.target : null;
			if (el?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']"))
				return;
			const k = e.key.toLowerCase();
			if (k === "j") go(1);
			else if (k === "k") go(-1);
			else if (k === "a") void approve();
			else if (k === "r" && cur && !rejectOpen) setRejectOpen(true);
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const counts = {
		all: inForm.length,
		rectified: inForm.filter((i) => i.status === "rectified").length,
		partial: inForm.filter((i) => i.status === "partial").length,
	};

	if (isLoading) return <PageSkeleton variant="split" label="正在加载待复核" />;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-5 pt-7 pb-4 md:px-8">
				<div>
					<h1 className="font-display text-[26px] leading-tight font-semibold">待复核</h1>
					<p className="mt-1.5 text-muted">
						责任人提交了整改、你还没确认的问题，跨所有收集中的表单，按提交时间从早到晚
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2.5">
					<AppSelect
						ariaLabel="按表单筛选"
						className="w-[200px]"
						value={formId}
						onChange={(v) => {
							setFormId(v);
							setSelId(null);
						}}
						options={[
							{ value: "all", label: `全部表单（${pool.length}）` },
							...forms.map((f) => ({
								value: f.id,
								label: `${f.title}（${f.count}）`,
							})),
						]}
					/>
					<Segmented
						ariaLabel="提交类型"
						value={status}
						onChange={(v) => {
							setStatus(v);
							setSelId(null);
						}}
						options={[
							{ value: "all", label: "全部", count: counts.all },
							{ value: "rectified", label: "已整改", count: counts.rectified },
							{ value: "partial", label: "部分整改", count: counts.partial },
						]}
					/>
				</div>
			</header>

			{order.length === 0 ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-3 pb-20 text-center text-muted">
					<span className="flex size-11 items-center justify-center rounded-full bg-st-ok-soft text-st-ok-fg">
						<Check className="size-5" />
					</span>
					<div className="font-display text-base font-semibold text-foreground">
						{pool.length ? "这个筛选下没有待复核" : "这一批都复核完了"}
					</div>
					<p>新的提交会出现在这里</p>
					<Link
						to="/admin/reports"
						className="mt-1 font-medium text-brand hover:text-brand-deep"
					>
						去看每日进度 →
					</Link>
				</div>
			) : (
				<div className="grid min-h-0 flex-1 md:grid-cols-[392px_minmax(0,1fr)]">
					<ScrollArea
						aria-label="待复核列表"
						className="max-h-[40vh] md:max-h-none"
						viewportRef={listRef}
						viewportProps={{ className: "lg-hl pr-3 pb-6 pl-4" }}
					>
						{groups.map((g) => (
							<section key={g.id}>
								<div className="sticky top-0 z-[2] flex h-[38px] items-center gap-2 bg-white px-2.5 text-[12.5px] font-semibold text-ink-2">
									<span className="min-w-0 flex-1 truncate">{g.title}</span>
									<span className="num font-medium text-muted">
										{g.rows.length}
									</span>
								</div>
								{g.rows.map((iss) => (
									<InboxRow
										key={iss.id}
										issue={iss}
										active={cur?.id === iss.id}
										onClick={() => setSelId(iss.id)}
									/>
								))}
							</section>
						))}
					</ScrollArea>

					{cur && (
						<section
							aria-label="复核这一条"
							className="flex min-h-0 flex-col overflow-hidden bg-paper md:mr-3 md:mb-3 md:rounded-2xl"
						>
							<div className="flex h-[52px] shrink-0 items-center gap-2 pr-3.5 pl-6">
								<Link
									to="/admin/forms/$formId"
									params={{ formId: cur.form_id }}
									search={{ tab: "submissions", issueId: cur.id }}
									className="truncate text-[13px] font-medium text-ink-2 hover:text-brand"
								>
									{cur.form_title}
								</Link>
								<span className="flex-1" />
								<span className="mr-2 hidden items-center gap-1 text-xs text-muted lg:flex">
									<Kbd>J</Kbd>
									<Kbd>K</Kbd> 切换
								</span>
								<span className="num min-w-[52px] text-right text-[13px] text-muted">
									{ci + 1} / {order.length}
								</span>
								<button
									type="button"
									aria-label="上一条"
									onClick={() => go(-1)}
									className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
								>
									<ChevronUp className="size-[17px]" />
								</button>
								<button
									type="button"
									aria-label="下一条"
									onClick={() => go(1)}
									className="flex size-8 items-center justify-center rounded-[9px] text-muted hover:bg-mist hover:text-foreground"
								>
									<ChevronDown className="size-[17px]" />
								</button>
							</div>

							<ScrollArea
								className="flex-1"
								fadeColor="var(--background)"
								viewportClassName="px-6 pt-0 pb-4"
								aria-label="复核详情"
							>
								<div className="flex items-center justify-between gap-4">
									<h2 className="truncate font-display text-xl leading-snug font-semibold">
										{getIssueDisplayTitle(cur)}
									</h2>
									<Segmented
										size="sm"
										ariaLabel="对比方式"
										value={mode}
										onChange={setMode}
										options={[
											{ value: "slide", label: "拖动对比" },
											{ value: "side", label: "左右并排" },
										]}
									/>
								</div>
								<div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-ink-2">
									<IssueStatusBadge status={cur.status} />
									<span className="flex items-center gap-1.5">
										<span className="flex size-[22px] items-center justify-center rounded-full bg-mist-2 text-[11px] font-semibold">
											{(cur.assignee_name || "?").slice(0, 1)}
										</span>
										{cur.assignee_name || "待认领"}
										<span className="text-muted">{cur.assignee_label}</span>
									</span>
									<span
										className="text-muted"
										title={formatDateTime(cur.rectification?.submitted_at)}
									>
										提交于 {formatRelativeTime(cur.rectification?.submitted_at)}
									</span>
									<LateBadge
										days={lateDays(
											cur.due_at,
											cur.rectification?.submitted_at ?? null,
										)}
									/>
								</div>
								{cur.title.trim() && cur.description.trim() && (
									<p className="mt-2 text-[13.5px] leading-relaxed whitespace-pre-wrap text-muted">
										{cur.description}
									</p>
								)}

								<div className="mt-3.5">
									<IssuePhotos
										issue={cur}
										mode={mode}
										frameClassName="h-[clamp(240px,42vh,400px)]"
										stripLayout="inline"
									/>
								</div>

								{cur.rectification?.note && (
									<div className="mt-3.5 rounded-xl bg-white px-3.5 py-3">
										<div className="text-xs text-muted">
											{cur.assignee_name || "责任人"} 的整改说明
										</div>
										<p className="mt-1 leading-relaxed whitespace-pre-wrap">
											{cur.rectification.note}
										</p>
									</div>
								)}
							</ScrollArea>

							<div className="shrink-0 px-6 pt-3 pb-3.5">
								<RejectComposer
									open={rejectOpen}
									reasons={reasons}
									onReasonsChange={setReasons}
									note={note}
									onNoteChange={setNote}
									assigneeName={cur.assignee_name}
									chipTone="white"
								/>
								<div className="flex items-center gap-2">
									{rejectOpen ? (
										<>
											<button
												type="button"
												onClick={() => setRejectOpen(false)}
												className="h-9 rounded-[10px] px-3.5 font-medium text-ink-2 hover:bg-mist"
											>
												取消
											</button>
											<button
												type="button"
												disabled={
													reject.isPending ||
													(!reasons.length && !note.trim())
												}
												onClick={() => void confirmReject()}
												className="h-9 rounded-[10px] bg-st-rej px-4 font-medium text-white hover:bg-st-rej-fg disabled:opacity-50"
											>
												确认驳回
											</button>
										</>
									) : (
										<button
											type="button"
											onClick={() => setRejectOpen(true)}
											className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-st-rej-soft px-4 font-medium text-st-rej-fg hover:bg-[#f8d7d3]"
										>
											驳回
											<Kbd className="bg-[rgba(168,42,33,0.1)] text-st-rej-fg">
												R
											</Kbd>
										</button>
									)}
									<span className="flex-1" />
									<button
										type="button"
										onClick={() => go(1)}
										className="h-9 rounded-[10px] px-3.5 font-medium text-ink-2 hover:bg-mist"
									>
										稍后再看
									</button>
									<button
										type="button"
										onClick={() => void approve()}
										disabled={confirm.isPending}
										className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-brand px-4 font-medium text-white hover:bg-brand-deep active:scale-[0.97] disabled:opacity-60"
									>
										<Check className="size-4" />
										{cur.status === "partial" ? "确认进度" : "通过"}
										<Kbd className="bg-white/18 text-white">A</Kbd>
									</button>
								</div>
							</div>
						</section>
					)}
				</div>
			)}
		</div>
	);
}

function InboxRow({
	issue,
	active,
	onClick,
}: {
	issue: IssueDTO;
	active: boolean;
	onClick: () => void;
}) {
	const thumb = issue.rectification?.photos[0] ?? issue.original_photos[0];
	const late = lateDays(issue.due_at, issue.rectification?.submitted_at ?? null);
	return (
		<button
			type="button"
			{...LIST_HIGHLIGHT_ITEM}
			onClick={onClick}
			aria-current={active ? "true" : undefined}
			className={cn(
				"flex h-[62px] w-full items-center gap-3 rounded-xl px-2.5 text-left outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
				active && "bg-brand-soft",
			)}
		>
			<span className="h-10 w-[52px] shrink-0 overflow-hidden rounded-lg bg-mist">
				{thumb ? (
					<img
						src={thumb.thumb_url}
						alt=""
						loading="lazy"
						className="size-full object-cover"
					/>
				) : (
					<Inbox className="m-auto mt-2.5 size-5 text-muted" />
				)}
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate font-medium">{getIssueDisplayTitle(issue)}</span>
				<span className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
					<IssueStatusBadge status={issue.status} className="h-5 px-2 text-[11.5px]" />
					<span className="truncate">
						{issue.assignee_name || "待认领"} ·{" "}
						{formatRelativeTime(issue.rectification?.submitted_at)}
					</span>
					<LateBadge days={late} />
				</span>
			</span>
		</button>
	);
}
