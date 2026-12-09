import type {
	AssigneeReportRowDTO,
	DailyProgressReportDTO,
	DailyProgressRowDTO,
} from "@entities/form/model/types";
import { Label, Switch } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatLocalISODate, offsetLocalISODate } from "@shared/lib/date";
import { formatPercent } from "@shared/lib/format";
import { DataTable, type DataTableColumn, type DataTableSort } from "@shared/ui/DataTable";
import { DateRangePicker, type DateRangePreset } from "@shared/ui/DateRangePicker";
import { PageSkeleton } from "@shared/ui/Loading";
import { Segmented } from "@shared/ui/Segmented";
import { FileSpreadsheet, FolderArchive, Search, X } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { DailyProgressCharts } from "./DailyProgressCharts";

type RangePresetKey = "today" | "7d" | "14d" | "30d" | "all" | "custom";
type TableTabKey = "summary" | "due" | "days" | "matrix" | "by_form" | "by_assignee";
type SummarySortKey = "overall" | "rate" | "comp" | "task";
type DailyFormRowDTO = DailyProgressReportDTO["by_form"][number];
type DailyAssigneeRowDTO = DailyProgressReportDTO["by_assignee"][number];

const PRESETS: Array<{
	key: Exclude<RangePresetKey, "custom" | "all">;
	label: string;
	offsetDays: number;
}> = [
	{ key: "today", label: "今日", offsetDays: 0 },
	{ key: "7d", label: "近 7 天", offsetDays: -6 },
	{ key: "14d", label: "近 14 天", offsetDays: -13 },
	{ key: "30d", label: "近 30 天", offsetDays: -29 },
];

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const FORM_DOT_COLORS = ["#1f5bd8", "#14a3b8", "#7c5cd6", "#e0782e", "#d6457a", "#5c8f2e"] as const;

const SUMMARY_SORT_HINTS: Record<SummarySortKey, string> = {
	rate: "按个人完成率排序",
	overall: "按占总进度排序，全员相加等于整体完成率",
	comp: "按占已完成排序，全员相加等于 100%",
	task: "按任务量排序",
};

const DEFAULT_PAGE_SIZE = 20;

export interface DailyProgressSectionProps {
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	report?: DailyProgressReportDTO;
	isLoading: boolean;
	error?: Error | null;
	exportUrl: string;
	/** 筛选栏最左侧的可选表单范围选择器（全局每日进度页传入，单表单省略） */
	scopeControl?: ReactNode;
	/** 是否在筛选栏右侧展示行内导出按钮（单表单进度页开启，全局页由页面顶栏承担） */
	showInlineExport?: boolean;
	/** 可选回调：打开完整明细与高清照片 ZIP 导出弹窗 */
	onOpenPackageExport?: () => void;
	/** 可选回调：点击责任人汇总行跳转到该责任人问题列表（null 表示未指派） */
	onSelectAssignee?: (assigneeId: string | null) => void;
	/** 是否展示「按表单明细」子表（跨表单全局报表开启，单表单关闭） */
	includeFormBreakdown?: boolean;
}

function assigneeMatrixKey(
	formId: string,
	assigneeId: string | null,
	name: string,
	label: string,
): string {
	if (assigneeId) return `${formId}:id:${assigneeId}`;
	if (!name || name === "未指派") return `${formId}:unassigned`;
	return `${formId}:name:${name}\u0000${label}`;
}

function clampAllRangeStart(earliest: string, today: string): string {
	if (!earliest) return offsetLocalISODate(-13);
	const minAllowed = offsetLocalISODate(-365);
	const start = earliest < minAllowed ? minAllowed : earliest;
	return start > today ? today : start;
}

function parseIsoWeekday(iso: string): number {
	const parts = iso.split("-").map(Number);
	if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
	return new Date(parts[0], parts[1] - 1, parts[2]).getDay();
}

function hashColorIndex(text: string): number {
	let h = 0;
	for (let i = 0; i < text.length; i++) {
		h = (h * 31 + text.charCodeAt(i)) | 0;
	}
	return Math.abs(h) % FORM_DOT_COLORS.length;
}

function matrixHeatTone(rect: number, part: number): { bg: string; fg: string } {
	if (rect >= 3) return { bg: "#1f5bd8", fg: "#ffffff" };
	if (rect === 2) return { bg: "#9dbbf2", fg: "#123a8c" };
	if (rect === 1) return { bg: "#d3e1fa", fg: "#1747ae" };
	if (part > 0) return { bg: "var(--st-part-soft)", fg: "var(--st-part-fg)" };
	return { bg: "#eef1f5", fg: "transparent" };
}

/**
 * 每日工作进度与责任人占比统计区块（全局「每日进度」与单表单「进度」标签共用）：
 * 对齐 UED Reports.dc.html 与 violet DataTable：稳定单行筛选栏、排版式 5 项汇总、
 * 固定高度四类图表画布与 5/6 个明细维度 DataTable。
 */
export function DailyProgressSection({
	from,
	to,
	onRangeChange,
	report,
	isLoading,
	error,
	exportUrl,
	scopeControl,
	showInlineExport = false,
	onOpenPackageExport,
	onSelectAssignee,
	includeFormBreakdown = false,
}: DailyProgressSectionProps) {
	const [tableTab, setTableTab] = useState<TableTabKey>("summary");
	const [onlyActivePref, setOnlyActivePref] = useState<boolean | null>(null);
	const [summarySearch, setSummarySearch] = useState("");
	const [summarySort, setSummarySort] = useState<DataTableSort>({
		key: "overall",
		order: "desc",
	});
	const [dailyAssigneeSearch, setDailyAssigneeSearch] = useState("");
	const [pageState, setPageState] = useState<{ tab: TableTabKey; page: number; size: number }>({
		tab: "summary",
		page: 1,
		size: DEFAULT_PAGE_SIZE,
	});

	const currentPage = pageState.tab === tableTab ? pageState.page : 1;
	const pageSize = pageState.size;
	const setPagination = (page: number, size: number) =>
		setPageState({ tab: tableTab, page, size });

	const today = offsetLocalISODate(0);
	// 记住最近一次已知的 earliest_issue_date，避免请求刷新期间「全部周期」选项闪烁消失
	const lastEarliestRef = useRef("");
	if (report?.earliest_issue_date) {
		lastEarliestRef.current = report.earliest_issue_date;
	}
	const earliestDate = report?.earliest_issue_date || lastEarliestRef.current;

	const allRangeStart = useMemo(
		() => (earliestDate ? clampAllRangeStart(earliestDate, today) : ""),
		[earliestDate, today],
	);

	const activePreset = useMemo<RangePresetKey>(() => {
		if (to !== today) return "custom";
		for (const p of PRESETS) {
			if (from === offsetLocalISODate(p.offsetDays)) return p.key;
		}
		if (allRangeStart && from === allRangeStart) return "all";
		return "custom";
	}, [from, to, today, allRangeStart]);

	const days = report?.days ?? [];
	const byForm = report?.by_form ?? [];
	const byAssignee = report?.by_assignee ?? [];
	const assigneeSummaries = report?.assignee_summaries ?? [];
	const overall = report?.overall ?? {
		total: 0,
		rectified: 0,
		partial: 0,
		pending: 0,
		rejected: 0,
		completion_rate: 0,
		state: "not_started" as const,
	};

	const activeDayCount = useMemo(
		() =>
			days.filter(
				(d) =>
					d.created_count > 0 ||
					d.partial_count > 0 ||
					d.rectified_count > 0 ||
					d.rejected_count > 0,
			).length,
		[days],
	);

	const onlyActiveDays =
		onlyActivePref !== null
			? onlyActivePref
			: activeDayCount > 0 && activeDayCount <= Math.floor(days.length / 2);

	const periodSummary = useMemo(() => {
		if (report?.period_summary) return report.period_summary;
		let created = 0;
		let partial = 0;
		let rectified = 0;
		let netRectified = 0;
		let rejected = 0;
		for (const d of days) {
			created += d.created_count;
			partial += d.partial_count;
			rectified += d.rectified_count;
			netRectified += d.net_rectified_count ?? d.rectified_count;
			rejected += d.rejected_count;
		}
		return {
			created_count: created,
			partial_count: partial,
			rectified_count: rectified,
			net_rectified_count: netRectified,
			rejected_count: rejected,
			active_days: activeDayCount,
			active_assignee_count: 0,
		};
	}, [report?.period_summary, days, activeDayCount]);

	const overallRatePct = useMemo(
		() => (overall.total > 0 ? (overall.rectified * 100) / overall.total : 0),
		[overall],
	);

	const summarySortKey: SummarySortKey =
		summarySort.key === "rate" ||
		summarySort.key === "comp" ||
		summarySort.key === "task" ||
		summarySort.key === "overall"
			? summarySort.key
			: "overall";

	const visibleSummaries = useMemo(() => {
		const q = summarySearch.trim().toLowerCase();
		const filtered = q
			? assigneeSummaries.filter(
					(r) =>
						r.assignee_name.toLowerCase().includes(q) ||
						r.assignee_label.toLowerCase().includes(q) ||
						(includeFormBreakdown && r.form_title.toLowerCase().includes(q)),
				)
			: [...assigneeSummaries];

		const getVal = (r: AssigneeReportRowDTO): number => {
			switch (summarySortKey) {
				case "rate":
					return r.completion_rate_pct;
				case "comp":
					return r.completed_share_pct;
				case "task":
					return r.task_share_pct;
				default:
					return r.overall_contribution_pct;
			}
		};

		filtered.sort((a, b) => {
			const diff = getVal(b) - getVal(a);
			if (diff !== 0) return summarySort.order === "asc" ? -diff : diff;
			return b.progress.total - a.progress.total;
		});
		return filtered;
	}, [assigneeSummaries, summarySearch, summarySortKey, summarySort.order, includeFormBreakdown]);

	const maxSummaryTotal = useMemo(
		() => Math.max(...assigneeSummaries.map((r) => r.progress.total), 1),
		[assigneeSummaries],
	);

	const visibleDaysDesc = useMemo(() => {
		const list =
			onlyActiveDays && activeDayCount > 0
				? days.filter(
						(d) =>
							d.created_count > 0 ||
							d.partial_count > 0 ||
							d.rectified_count > 0 ||
							d.rejected_count > 0,
					)
				: days;
		return [...list].reverse();
	}, [days, onlyActiveDays, activeDayCount]);

	const matrixModel = useMemo(() => {
		const candidateDates =
			onlyActiveDays || days.length > 31
				? days
						.filter(
							(d) =>
								d.rectified_count > 0 ||
								d.partial_count > 0 ||
								d.rejected_count > 0,
						)
						.map((d) => d.date)
				: days.map((d) => d.date);
		const dates =
			candidateDates.length > 0
				? candidateDates
				: days.slice(-Math.min(days.length, 14)).map((d) => d.date);

		const cellMap = new Map<string, { rect: number; part: number; rej: number }>();
		const colTotals = new Map<string, { rect: number; part: number }>();
		for (const row of byAssignee) {
			const rk = assigneeMatrixKey(
				row.form_id,
				row.assignee_id,
				row.assignee_name,
				row.assignee_label,
			);
			const key = `${rk}|${row.date}`;
			const cur = cellMap.get(key) ?? { rect: 0, part: 0, rej: 0 };
			cur.rect += row.rectified_count;
			cur.part += row.partial_count;
			cur.rej += row.rejected_count;
			cellMap.set(key, cur);

			const ct = colTotals.get(row.date) ?? { rect: 0, part: 0 };
			ct.rect += row.rectified_count;
			ct.part += row.partial_count;
			colTotals.set(row.date, ct);
		}
		return { dates, cellMap, colTotals };
	}, [days, byAssignee, onlyActiveDays]);

	const filteredDailyAssignee = useMemo(() => {
		const q = dailyAssigneeSearch.trim().toLowerCase();
		if (!q) return byAssignee;
		return byAssignee.filter(
			(r) =>
				r.assignee_name.toLowerCase().includes(q) ||
				r.assignee_label.toLowerCase().includes(q) ||
				r.date.includes(q) ||
				(includeFormBreakdown && r.form_title.toLowerCase().includes(q)),
		);
	}, [byAssignee, dailyAssigneeSearch, includeFormBreakdown]);

	const rangePresets = useMemo<DateRangePreset[]>(() => {
		const now = new Date();
		const monthStart = formatLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));
		const lastMonthStart = formatLocalISODate(
			new Date(now.getFullYear(), now.getMonth() - 1, 1),
		);
		const lastMonthEnd = formatLocalISODate(new Date(now.getFullYear(), now.getMonth(), 0));
		const list: DateRangePreset[] = [
			{ label: "今天", range: { from: today, to: today } },
			{ label: "最近 7 天", range: { from: offsetLocalISODate(-6), to: today } },
			{ label: "最近 14 天", range: { from: offsetLocalISODate(-13), to: today } },
			{ label: "最近 30 天", range: { from: offsetLocalISODate(-29), to: today } },
			{ label: "本月", hint: "至今", range: { from: monthStart, to: today } },
			{ label: "上个月", range: { from: lastMonthStart, to: lastMonthEnd } },
		];
		if (allRangeStart)
			list.push({
				label: "全部周期",
				hint: "自最早一题",
				range: { from: allRangeStart, to: today },
			});
		return list;
	}, [today, allRangeStart]);

	const dueStats = report?.due_stats;
	const dueRows = useMemo(
		() =>
			[...assigneeSummaries]
				.filter((r) => r.progress.total > 0)
				.sort(
					(a, b) =>
						b.due_stats.overdue_count - a.due_stats.overdue_count ||
						b.due_stats.due_soon_count - a.due_stats.due_soon_count ||
						b.progress.total -
							b.progress.rectified -
							(a.progress.total - a.progress.rectified),
				),
		[assigneeSummaries],
	);

	const maxDueOpen = useMemo(
		() => Math.max(...dueRows.map((r) => r.progress.total - r.progress.rectified), 1),
		[dueRows],
	);

	const dueTotals = useMemo(() => {
		const open = dueRows.reduce((s, r) => s + (r.progress.total - r.progress.rectified), 0);
		const over = dueRows.reduce((s, r) => s + r.due_stats.overdue_count, 0);
		const soon = dueRows.reduce((s, r) => s + r.due_stats.due_soon_count, 0);
		const oldest = dueRows.reduce<number | null>((max, r) => {
			if (!r.due_stats.oldest_open_at) return max;
			const d = Math.max(
				0,
				Math.floor(
					(Date.now() - new Date(r.due_stats.oldest_open_at).getTime()) / 86_400_000,
				),
			);
			return max === null ? d : Math.max(max, d);
		}, null);
		return { open, over, soon, oldest };
	}, [dueRows]);

	const showEventDiffHint =
		periodSummary.rectified_count > 0 &&
		periodSummary.rectified_count !== periodSummary.net_rectified_count;

	const quickOptions = useMemo(() => {
		const opts: Array<{ value: string; label: string }> = [
			{ value: "7d", label: "近 7 天" },
			{ value: "14d", label: "近 14 天" },
			{ value: "30d", label: "近 30 天" },
		];
		if (allRangeStart) opts.push({ value: "all", label: "全部周期" });
		return opts;
	}, [allRangeStart]);

	const handleQuickChange = (key: string) => {
		if (key === "all" && allRangeStart) {
			onRangeChange(allRangeStart, today);
			return;
		}
		const preset = PRESETS.find((p) => p.key === key);
		if (preset) onRangeChange(offsetLocalISODate(preset.offsetDays), offsetLocalISODate(0));
	};

	const detailTabs = useMemo(() => {
		const list: Array<{
			id: TableTabKey;
			label: string;
			count: string | number;
			danger?: boolean;
		}> = [{ id: "summary", label: "责任人进度与占比", count: assigneeSummaries.length }];
		if (dueStats) {
			list.push({
				id: "due",
				label: "超期与时效",
				count: dueStats.overdue_count,
				danger: dueStats.overdue_count > 0,
			});
		}
		list.push(
			{ id: "days", label: "按日汇总", count: visibleDaysDesc.length },
			{ id: "matrix", label: "责任人×日期", count: `${matrixModel.dates.length} 天` },
		);
		if (includeFormBreakdown) {
			list.push({ id: "by_form", label: "按表单明细", count: byForm.length });
		}
		list.push({ id: "by_assignee", label: "每日提交流水", count: byAssignee.length });
		return list;
	}, [
		assigneeSummaries.length,
		dueStats,
		visibleDaysDesc.length,
		matrixModel.dates.length,
		includeFormBreakdown,
		byForm.length,
		byAssignee.length,
	]);

	// ── 列定义：全部 6 个明细表对齐 Reports.dc.html + violet DataTable ──

	const summaryColumns = useMemo<DataTableColumn<AssigneeReportRowDTO>[]>(() => {
		const okPct = overall.total > 0 ? (overall.rectified / overall.total) * 100 : 0;
		const partPct = overall.total > 0 ? (overall.partial / overall.total) * 100 : 0;
		const rejPct = overall.total > 0 ? (overall.rejected / overall.total) * 100 : 0;
		const pendPct = Math.max(0, 100 - okPct - partPct - rejPct);
		return [
			{
				key: "assignee",
				header: "责任人",
				width: includeFormBreakdown ? "240px" : "200px",
				cell: (row) => {
					const name = row.assignee_name || "未指派";
					const subParts = [
						row.assignee_label || null,
						`${row.progress.total} 题`,
						includeFormBreakdown && row.form_title ? row.form_title : null,
					].filter(Boolean);
					return (
						<div className="flex min-w-0 items-center gap-2.5">
							<span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-mist text-[12.5px] font-semibold text-ink-2">
								{name.slice(0, 1)}
							</span>
							<div className="min-w-0 leading-tight">
								<div className="truncate font-medium text-foreground">{name}</div>
								<div className="num mt-0.5 truncate text-xs text-muted">
									{subParts.join(" · ")}
								</div>
							</div>
						</div>
					);
				},
				footer: (
					<span>
						合计{" "}
						<span className="num text-[12.5px] font-normal text-muted">
							{assigneeSummaries.length} 人 · {overall.total} 题
						</span>
					</span>
				),
			},
			{
				key: "dist",
				minWidth: 220,
				header: (
					<span className="inline-flex items-center gap-3 text-[12px] text-ink-2">
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-st-ok" />
							完全
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-st-part" />
							部分
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-st-rej" />
							退回
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-mist-2" />
							待整改
						</span>
					</span>
				),
				cell: (row) => {
					const p = row.progress;
					if (p.total === 0) return <span className="text-xs text-muted">—</span>;
					const bw = (p.total / maxSummaryTotal) * 100;
					const w1 = (p.rectified / p.total) * 100;
					const w2 = (p.partial / p.total) * 100;
					const w3 = (p.rejected / p.total) * 100;
					const w4 = Math.max(0, 100 - w1 - w2 - w3);
					return (
						<div
							className="flex h-2.5 overflow-hidden rounded-[5px]"
							style={{ width: `${Math.max(bw, 4)}%` }}
							title={`完全 ${p.rectified} · 部分 ${p.partial} · 退回 ${p.rejected} · 待整改 ${p.pending}`}
						>
							{w1 > 0 && (
								<i className="h-full bg-st-ok" style={{ width: `${w1}%` }} />
							)}
							{w2 > 0 && (
								<i className="h-full bg-st-part" style={{ width: `${w2}%` }} />
							)}
							{w3 > 0 && (
								<i className="h-full bg-st-rej" style={{ width: `${w3}%` }} />
							)}
							{w4 > 0 && (
								<i className="h-full bg-mist-2" style={{ width: `${w4}%` }} />
							)}
						</div>
					);
				},
				footer: overall.total > 0 && (
					<div className="flex h-2.5 w-full overflow-hidden rounded-[5px]">
						{okPct > 0 && (
							<i className="h-full bg-st-ok" style={{ width: `${okPct}%` }} />
						)}
						{partPct > 0 && (
							<i className="h-full bg-st-part" style={{ width: `${partPct}%` }} />
						)}
						{rejPct > 0 && (
							<i className="h-full bg-st-rej" style={{ width: `${rejPct}%` }} />
						)}
						{pendPct > 0 && (
							<i className="h-full bg-mist-2" style={{ width: `${pendPct}%` }} />
						)}
					</div>
				),
			},
			{
				key: "rate",
				header: "个人完成率",
				headerTitle: "个人完全整改 ÷ 个人题数",
				width: "108px",
				align: "right",
				sortable: true,
				cell: (row) => formatPercent(row.completion_rate_pct),
				footer: formatPercent(overallRatePct),
			},
			{
				key: "overall",
				header: "占总进度",
				headerTitle: "个人完全整改 ÷ 全部题数，全员相加 = 总完成率",
				width: "104px",
				align: "right",
				sortable: true,
				cell: (row) => (
					<span className="font-medium text-st-ok-fg">
						{formatPercent(row.overall_contribution_pct)}
					</span>
				),
				footer: <span className="text-st-ok-fg">{formatPercent(overallRatePct)}</span>,
			},
			{
				key: "comp",
				header: "占已完成",
				headerTitle: "个人完全整改 ÷ 全部完全整改，全员相加 = 100%",
				width: "104px",
				align: "right",
				sortable: true,
				cell: (row) => formatPercent(row.completed_share_pct),
				footer: overall.rectified > 0 ? "100%" : "0%",
			},
			{
				key: "task",
				header: "任务量占比",
				headerTitle: "个人题数 ÷ 全部题数",
				width: "110px",
				align: "right",
				sortable: true,
				cell: (row) => (
					<span className="text-muted">{formatPercent(row.task_share_pct)}</span>
				),
				footer: overall.total > 0 ? "100%" : "0%",
			},
		];
	}, [assigneeSummaries.length, includeFormBreakdown, maxSummaryTotal, overall, overallRatePct]);

	const dueColumns = useMemo<DataTableColumn<AssigneeReportRowDTO>[]>(() => {
		return [
			{
				key: "assignee",
				header: "责任人",
				width: includeFormBreakdown ? "230px" : "190px",
				cell: (row) => {
					const name = row.assignee_name || "未指派";
					const sub = [
						row.assignee_label || null,
						includeFormBreakdown && row.form_title ? row.form_title : null,
					]
						.filter(Boolean)
						.join(" · ");
					return (
						<div className="flex min-w-0 items-center gap-2.5">
							<span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-mist text-[12.5px] font-semibold text-ink-2">
								{name.slice(0, 1)}
							</span>
							<div className="min-w-0 leading-tight">
								<div className="truncate font-medium text-foreground">{name}</div>
								{sub && (
									<div className="mt-0.5 truncate text-xs text-muted">{sub}</div>
								)}
							</div>
						</div>
					);
				},
				footer: (
					<span>
						合计{" "}
						<span className="num text-[12.5px] font-normal text-muted">
							{dueRows.length} 人
						</span>
					</span>
				),
			},
			{
				key: "open_bar",
				minWidth: 200,
				header: (
					<span className="inline-flex items-center gap-3 text-[12px] text-ink-2">
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-st-rej" />
							已超期
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-st-part" />3
							天内到期
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block size-[9px] rounded-[3px] bg-mist-2" />
							其余未完成
						</span>
					</span>
				),
				cell: (row) => {
					const open = row.progress.total - row.progress.rectified;
					if (open <= 0) return <span className="text-xs text-muted">—</span>;
					const bw = (open / maxDueOpen) * 100;
					const w1 = (row.due_stats.overdue_count / open) * 100;
					const w2 = (row.due_stats.due_soon_count / open) * 100;
					const w3 = Math.max(0, 100 - w1 - w2);
					return (
						<div
							className="flex h-2.5 overflow-hidden rounded-[5px]"
							style={{ width: `${Math.max(bw, 4)}%` }}
						>
							{w1 > 0 && (
								<i className="h-full bg-st-rej" style={{ width: `${w1}%` }} />
							)}
							{w2 > 0 && (
								<i className="h-full bg-st-part" style={{ width: `${w2}%` }} />
							)}
							{w3 > 0 && (
								<i className="h-full bg-mist-2" style={{ width: `${w3}%` }} />
							)}
						</div>
					);
				},
				footer: null,
			},
			{
				key: "open",
				header: "未完成",
				width: "88px",
				align: "right",
				cell: (row) => row.progress.total - row.progress.rectified,
				footer: dueTotals.open,
			},
			{
				key: "overdue",
				header: "已超期",
				width: "88px",
				align: "right",
				cell: (row) => (
					<span
						className={
							row.due_stats.overdue_count > 0
								? "font-semibold text-st-rej-fg"
								: "text-muted"
						}
					>
						{row.due_stats.overdue_count}
					</span>
				),
				footer: (
					<span className={dueTotals.over > 0 ? "text-st-rej-fg" : undefined}>
						{dueTotals.over}
					</span>
				),
			},
			{
				key: "soon",
				header: "3 天内到期",
				width: "96px",
				align: "right",
				cell: (row) => row.due_stats.due_soon_count,
				footer: dueTotals.soon,
			},
			{
				key: "avg",
				header: "平均整改天数",
				width: "110px",
				align: "right",
				cell: (row) =>
					row.due_stats.avg_rectify_days !== null
						? `${row.due_stats.avg_rectify_days.toFixed(1)} 天`
						: "—",
				footer:
					dueStats?.avg_rectify_days != null
						? `${dueStats.avg_rectify_days.toFixed(1)} 天`
						: "—",
			},
			{
				key: "oldest",
				header: "最久未整改",
				width: "100px",
				align: "right",
				cell: (row) => {
					const oldest = row.due_stats.oldest_open_at
						? Math.max(
								0,
								Math.floor(
									(Date.now() -
										new Date(row.due_stats.oldest_open_at).getTime()) /
										86_400_000,
								),
							)
						: null;
					return (
						<span className={oldest !== null && oldest > 7 ? "text-st-rej-fg" : ""}>
							{oldest !== null ? `${oldest} 天` : "—"}
						</span>
					);
				},
				footer: dueTotals.oldest !== null ? `${dueTotals.oldest} 天` : "—",
			},
		];
	}, [dueRows.length, dueStats?.avg_rectify_days, dueTotals, includeFormBreakdown, maxDueOpen]);

	const dayColumns = useMemo<DataTableColumn<DailyProgressRowDTO>[]>(
		() => [
			{
				key: "date",
				header: "日期",
				width: "154px",
				cell: (row) => (
					<span className="num">
						{row.date}
						<span className="ml-2 text-xs text-muted">
							周{WEEKDAYS[parseIsoWeekday(row.date)]}
						</span>
					</span>
				),
			},
			{
				key: "created",
				header: "新增",
				width: "84px",
				align: "right",
				cell: (row) => row.created_count || "—",
			},
			{
				key: "rectified",
				header: "完全整改",
				width: "92px",
				align: "right",
				cell: (row) => (
					<span className={row.rectified_count > 0 ? "font-medium text-st-ok-fg" : ""}>
						{row.rectified_count || "—"}
					</span>
				),
			},
			{
				key: "partial",
				header: "部分整改",
				width: "92px",
				align: "right",
				cell: (row) => row.partial_count || "—",
			},
			{
				key: "rejected",
				header: "退回",
				width: "84px",
				align: "right",
				cell: (row) => (
					<span className={row.rejected_count > 0 ? "text-st-rej-fg" : "text-muted"}>
						{row.rejected_count || "—"}
					</span>
				),
			},
			{
				key: "net",
				header: "净达标",
				width: "84px",
				align: "right",
				cell: (row) => row.net_rectified_count || "—",
			},
			{
				key: "rate",
				header: "累计完成率",
				minWidth: 220,
				headerClassName: "pl-6",
				cellClassName: "pl-6",
				cell: (row) => {
					const ratePct = row.completion_rate_pct ?? row.completion_rate;
					return (
						<div className="flex items-center gap-2.5">
							<span className="flex h-2.5 flex-1 overflow-hidden rounded-[5px] bg-mist">
								<i
									className="block h-full rounded-[5px] bg-brand transition-[width] duration-500"
									style={{ width: `${Math.min(100, Math.max(0, ratePct))}%` }}
								/>
							</span>
							<span className="num w-12 text-right text-foreground">
								{formatPercent(ratePct)}
							</span>
						</div>
					);
				},
			},
		],
		[],
	);

	const matrixColumns = useMemo<DataTableColumn<AssigneeReportRowDTO>[]>(() => {
		const cols: DataTableColumn<AssigneeReportRowDTO>[] = [
			{
				key: "assignee",
				header: "责任人",
				width: "160px",
				sticky: "left",
				cell: (row) => (
					<div className="min-w-0 leading-tight">
						<div className="truncate font-medium text-foreground">
							{row.assignee_name || "未指派"}
							{row.assignee_label && (
								<span className="ml-1 text-[11px] font-normal text-muted">
									{row.assignee_label}
								</span>
							)}
						</div>
						{includeFormBreakdown && row.form_title && (
							<div className="truncate text-[11px] font-normal text-muted">
								{row.form_title}
							</div>
						)}
					</div>
				),
				footer: "当日合计",
			},
		];

		for (const d of matrixModel.dates) {
			const wk = parseIsoWeekday(d);
			const weekend = wk === 0 || wk === 6;
			const dayNum = Number(d.slice(8)) || d.slice(5);
			const ct = matrixModel.colTotals.get(d);
			cols.push({
				key: `d:${d}`,
				width: "44px",
				align: "center",
				headerClassName: "!px-1",
				cellClassName: "!px-1",
				footerClassName: "!px-1",
				header: (
					<div className={cn("num leading-tight", weekend && "text-[#8a93a3]")}>
						<div>{dayNum}</div>
						<div className="text-[10.5px] font-normal">{WEEKDAYS[wk]}</div>
					</div>
				),
				cell: (row) => {
					const rk = assigneeMatrixKey(
						row.form_id,
						row.assignee_id,
						row.assignee_name,
						row.assignee_label,
					);
					const cell = matrixModel.cellMap.get(`${rk}|${d}`);
					const rect = cell?.rect ?? 0;
					const part = cell?.part ?? 0;
					const { bg, fg } = matrixHeatTone(rect, part);
					const label = rect > 0 ? String(rect) : part > 0 ? `部${part}` : "";
					return (
						<span
							className="num mx-auto inline-flex h-[26px] w-[34px] items-center justify-center rounded-[5px] text-[11px] font-medium transition-shadow hover:shadow-[inset_0_0_0_1.5px_var(--color-ink)]"
							style={{ backgroundColor: bg, color: fg }}
							title={`${row.assignee_name || "未指派"} ${d}：完全整改 ${rect} 题${part > 0 ? `，部分整改 ${part} 题` : ""}`}
						>
							{label}
						</span>
					);
				},
				footer: (
					<span className={ct?.rect ? "text-brand-deep" : "text-muted"}>
						{ct?.rect || "—"}
					</span>
				),
			});
		}

		cols.push({
			key: "sum",
			header: "合计",
			width: "72px",
			align: "right",
			sticky: "right",
			cell: (row) => (
				<span className="font-semibold text-foreground">{row.period_rectified || 0}</span>
			),
			footer: <span className="text-brand-deep">{periodSummary.rectified_count}</span>,
		});

		return cols;
	}, [includeFormBreakdown, matrixModel, periodSummary.rectified_count]);

	const formColumns = useMemo<DataTableColumn<DailyFormRowDTO>[]>(
		() => [
			{
				key: "date",
				header: "日期",
				width: "140px",
				cell: (row) => <span className="num text-foreground">{row.date}</span>,
			},
			{
				key: "form",
				header: "表单",
				minWidth: 220,
				cell: (row) => (
					<span className="inline-flex min-w-0 items-center gap-2 font-medium text-foreground">
						<span
							className="size-2 shrink-0 rounded-[2px]"
							style={{
								backgroundColor: FORM_DOT_COLORS[hashColorIndex(row.form_id)],
							}}
						/>
						<span className="truncate">{row.form_title}</span>
					</span>
				),
			},
			{
				key: "rectified",
				header: "完全整改",
				width: "108px",
				align: "right",
				cell: (row) => (
					<span className={row.rectified_count > 0 ? "font-medium text-st-ok-fg" : ""}>
						{row.rectified_count || "—"}
					</span>
				),
			},
			{
				key: "partial",
				header: "部分整改",
				width: "108px",
				align: "right",
				cell: (row) => row.partial_count || "—",
			},
			{
				key: "rejected",
				header: "退回",
				width: "96px",
				align: "right",
				cell: (row) => (
					<span className={row.rejected_count > 0 ? "text-st-rej-fg" : "text-muted"}>
						{row.rejected_count || "—"}
					</span>
				),
			},
			{
				key: "created",
				header: "新增",
				width: "96px",
				align: "right",
				cell: (row) => row.created_count || "—",
			},
		],
		[],
	);

	const flowColumns = useMemo<DataTableColumn<DailyAssigneeRowDTO>[]>(() => {
		const cols: DataTableColumn<DailyAssigneeRowDTO>[] = [
			{
				key: "date",
				header: "日期",
				width: "140px",
				cell: (row) => <span className="num text-foreground">{row.date}</span>,
			},
		];
		if (includeFormBreakdown) {
			cols.push({
				key: "form",
				header: "表单",
				minWidth: 180,
				cell: (row) => (
					<span className="block max-w-[260px] truncate text-foreground">
						{row.form_title}
					</span>
				),
			});
		}
		cols.push(
			{
				key: "who",
				header: "责任人",
				width: "180px",
				cell: (row) => {
					const name = row.assignee_name || "未指派";
					return (
						<span className="inline-flex items-center gap-2">
							<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-mist text-[11px] font-semibold text-ink-2">
								{name.slice(0, 1)}
							</span>
							<span className="font-medium text-foreground">{name}</span>
							{row.assignee_label && (
								<span className="text-xs text-muted">{row.assignee_label}</span>
							)}
						</span>
					);
				},
			},
			{
				key: "rectified",
				header: "完全整改",
				width: "104px",
				align: "right",
				cell: (row) => (
					<span className={row.rectified_count > 0 ? "font-medium text-st-ok-fg" : ""}>
						{row.rectified_count || "—"}
					</span>
				),
			},
			{
				key: "partial",
				header: "部分整改",
				width: "104px",
				align: "right",
				cell: (row) => row.partial_count || "—",
			},
			{
				key: "rejected",
				header: "退回",
				width: "96px",
				align: "right",
				cell: (row) => (
					<span className={row.rejected_count > 0 ? "text-st-rej-fg" : "text-muted"}>
						{row.rejected_count || "—"}
					</span>
				),
			},
		);
		return cols;
	}, [includeFormBreakdown]);

	// ── 客户端分页切片 ──
	const slicePage = <T,>(items: T[]) => {
		const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
		const safePage = Math.min(currentPage, totalPages);
		const start = (safePage - 1) * pageSize;
		return {
			rows: items.slice(start, start + pageSize),
			pagination: {
				page: safePage,
				pageSize,
				total: items.length,
				onChange: setPagination,
			},
		};
	};

	const summaryPage = slicePage(visibleSummaries);
	const duePage = slicePage(dueRows);
	const daysPage = slicePage(visibleDaysDesc);
	const matrixPage = slicePage(assigneeSummaries);
	const formPage = slicePage(byForm);
	const flowPage = slicePage(filteredDailyAssignee);

	const showInitialSkeleton = isLoading && !report;

	return (
		<div className="space-y-6">
			{/* 筛选栏：固定宽度日期触发器 + 稳定快捷范围，避免切换日期产生布局抖动 */}
			<div className="flex flex-wrap items-center gap-2.5">
				{scopeControl}
				<DateRangePicker
					value={{ from, to }}
					onChange={(r) => onRangeChange(r.from, r.to)}
					presets={rangePresets}
					min={allRangeStart || undefined}
					max={today}
				/>
				<Segmented
					ariaLabel="快捷范围"
					size="sm"
					value={
						activePreset === "7d" ||
						activePreset === "14d" ||
						activePreset === "30d" ||
						activePreset === "all"
							? activePreset
							: ""
					}
					onChange={handleQuickChange}
					options={quickOptions}
				/>
				<span className="hidden flex-1 lg:block" />
				<div className="flex flex-wrap items-center gap-2.5">
					<Switch
						size="sm"
						isSelected={onlyActiveDays}
						onChange={(checked) => setOnlyActivePref(checked)}
					>
						<Switch.Content className="flex items-center gap-2">
							<Label className="cursor-pointer text-[13px] font-normal text-ink-2">
								只看活跃日
							</Label>
							<Switch.Control>
								<Switch.Thumb />
							</Switch.Control>
						</Switch.Content>
					</Switch>
					{(showInlineExport || onOpenPackageExport) && (
						<>
							<span aria-hidden="true" className="h-[18px] w-px bg-mist-2" />
							{showInlineExport && (
								<a
									href={exportUrl}
									className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
								>
									<FileSpreadsheet className="size-4" />
									导出本表单进度表
								</a>
							)}
							{onOpenPackageExport && (
								<button
									type="button"
									onClick={onOpenPackageExport}
									className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
								>
									<FolderArchive className="size-4 text-accent" />
									导出明细与图 (.zip)
								</button>
							)}
						</>
					)}
				</div>
			</div>

			{/* 区间汇总：排版而非卡片；当前超期按实时状态统计 */}
			<div className="flex flex-wrap items-end gap-x-8 gap-y-5">
				<Metric label="当前整体完成" className="min-w-[200px]">
					<span className="num text-[34px] leading-none font-semibold text-st-ok-fg">
						{overallRatePct.toFixed(1)}
					</span>
					<span className="num text-lg text-st-ok-fg">%</span>
					<span className="num ml-2 text-sm text-muted">
						{overall.rectified} / {overall.total} 题
					</span>
					<span
						className="mt-2.5 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-mist"
						aria-hidden="true"
					>
						{(
							[
								[overall.rectified, "var(--st-ok)"],
								[overall.partial, "var(--st-part)"],
								[overall.rejected, "var(--st-rej)"],
							] as const
						).map(([n, c]) => (
							<span
								key={c}
								className="h-full rounded-full"
								style={{
									width: `${overall.total ? (n / overall.total) * 100 : 0}%`,
									background: c,
								}}
							/>
						))}
					</span>
					<span className="num mt-1.5 block text-xs text-muted">
						部分 {overall.partial} · 待改 {overall.pending} · 退回 {overall.rejected}
					</span>
				</Metric>
				<span aria-hidden="true" className="hidden w-px self-stretch bg-mist lg:block" />
				<Metric
					label="区间净达标"
					foot={
						showEventDiffHint
							? `区间提交过完全整改 ${periodSummary.rectified_count} 题（含重提）`
							: "与累计完成增量口径一致"
					}
				>
					<span className="num text-[34px] leading-none font-semibold">
						{periodSummary.net_rectified_count}
					</span>
					{overall.total > 0 && periodSummary.net_rectified_count > 0 && (
						<span className="num ml-1.5 text-[13px] text-st-ok-fg">
							+
							{formatPercent(
								(periodSummary.net_rectified_count * 100) / overall.total,
							)}
						</span>
					)}
				</Metric>
				<Metric
					label="区间部分整改"
					foot={
						periodSummary.active_assignee_count > 0
							? `活跃 ${periodSummary.active_assignee_count} 人 · ${periodSummary.active_days} 天`
							: `活跃 ${periodSummary.active_days} 天`
					}
				>
					<span className="num text-[34px] leading-none font-semibold">
						{periodSummary.partial_count}
					</span>
				</Metric>
				<Metric label="区间新增 / 退回" foot="退回按问题去重统计">
					<span className="num text-[34px] leading-none font-semibold">
						+{periodSummary.created_count}
					</span>
					{periodSummary.rejected_count > 0 && (
						<span className="num ml-2.5 text-lg font-semibold text-st-rej-fg">
							退回 {periodSummary.rejected_count}
						</span>
					)}
				</Metric>
				{dueStats && (
					<>
						<span
							aria-hidden="true"
							className="hidden w-px self-stretch bg-mist lg:block"
						/>
						<Metric
							label="当前超期"
							foot={`3 天内到期 ${dueStats.due_soon_count}${
								dueStats.avg_rectify_days !== null
									? ` · 平均 ${dueStats.avg_rectify_days.toFixed(1)} 天整改`
									: ""
							}`}
						>
							<span
								className={cn(
									"num text-[34px] leading-none font-semibold",
									dueStats.overdue_count > 0
										? "text-st-rej-fg"
										: "text-foreground",
								)}
							>
								{dueStats.overdue_count}
							</span>
							<span className="ml-1.5 text-[13px] text-muted">题未按期</span>
						</Metric>
					</>
				)}
			</div>

			{showInitialSkeleton ? (
				<PageSkeleton variant="report" label="正在统计进度与占比" />
			) : error && !report ? (
				<div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-6 text-center text-xs text-danger">
					{error.message || "加载每日进度失败"}
				</div>
			) : days.length === 0 ? (
				<div className="rounded-xl border border-dashed border-border py-10 text-center text-xs text-muted">
					所选日期区间内暂无统计数据
				</div>
			) : (
				<>
					{/* 四类图表画布（固定高度无切换抖动，对齐设计稿 .pane） */}
					<div className="rounded-[18px] bg-paper px-6 py-[22px]">
						<DailyProgressCharts
							overall={overall}
							days={days}
							assigneeSummaries={assigneeSummaries}
							includeFormBreakdown={includeFormBreakdown}
							onlyActiveDays={onlyActiveDays}
							activeDayCount={activeDayCount}
						/>
					</div>

					{/* 多维明细：单行固定高度标签栏 + violet 风格 DataTable */}
					<div className="space-y-2.5">
						<div className="flex min-h-[36px] flex-wrap items-center justify-between gap-3">
							<div
								role="tablist"
								aria-label="明细维度"
								className="flex flex-wrap items-center gap-1"
							>
								{detailTabs.map((t) => {
									const on = tableTab === t.id;
									return (
										<button
											key={t.id}
											type="button"
											role="tab"
											aria-selected={on}
											onClick={() => {
												setTableTab(t.id);
												setPageState((prev) => ({
													...prev,
													tab: t.id,
													page: 1,
												}));
											}}
											className={cn(
												"inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-[13.5px] font-medium outline-none transition-colors focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
												on
													? "bg-brand-soft text-brand-deep"
													: "text-muted hover:bg-paper hover:text-foreground",
											)}
										>
											{t.label}
											<span
												className={cn(
													"num text-xs",
													t.danger
														? "text-st-rej-fg"
														: on
															? "text-brand-deep"
															: "text-muted",
												)}
											>
												{t.count}
											</span>
										</button>
									);
								})}
							</div>

							{/* 右侧上下文说明或搜索框：与左侧标签同行，切换标签不产生竖向跳动 */}
							{tableTab === "summary" && (
								<div className="flex flex-wrap items-center gap-3">
									<span className="hidden text-[12.5px] text-muted xl:inline">
										{SUMMARY_SORT_HINTS[summarySortKey]}
									</span>
									{assigneeSummaries.length > 0 && (
										<CompactSearch
											ariaLabel="筛选责任人"
											placeholder="搜索姓名/标签…"
											value={summarySearch}
											onChange={(v) => {
												setSummarySearch(v);
												setPagination(1, pageSize);
											}}
										/>
									)}
								</div>
							)}

							{tableTab === "due" && (
								<span className="text-[12.5px] text-muted">
									平均整改天数 = 下发到完全整改
								</span>
							)}

							{tableTab === "days" &&
								days.length > activeDayCount &&
								activeDayCount > 0 && (
									<div className="flex items-center gap-2 text-[12.5px] text-muted">
										<span>
											{onlyActiveDays
												? `已隐藏 ${days.length - activeDayCount} 个无动态日期`
												: `正在展示全部 ${days.length} 天`}
										</span>
										<button
											type="button"
											onClick={() => setOnlyActivePref(!onlyActiveDays)}
											className="font-medium text-brand hover:underline"
										>
											{onlyActiveDays ? "展开全部" : "仅看活跃日"}
										</button>
									</div>
								)}

							{tableTab === "matrix" && (
								<div className="flex items-center gap-2 text-xs text-muted">
									<span>每格 = 当天完全整改数</span>
									<span className="inline-flex gap-0.5" aria-hidden="true">
										<span className="h-3 w-4 rounded-[3px] bg-[#eef1f5]" />
										<span className="h-3 w-4 rounded-[3px] bg-[#d3e1fa]" />
										<span className="h-3 w-4 rounded-[3px] bg-[#9dbbf2]" />
										<span className="h-3 w-4 rounded-[3px] bg-brand" />
									</span>
								</div>
							)}

							{tableTab === "by_assignee" && (
								<CompactSearch
									ariaLabel="筛选责任人流水"
									placeholder="搜索责任人、表单或日期"
									value={dailyAssigneeSearch}
									onChange={(v) => {
										setDailyAssigneeSearch(v);
										setPagination(1, pageSize);
									}}
									className="w-[240px]"
								/>
							)}
						</div>

						{/* Tab 1: 责任人进度与占比 */}
						{tableTab === "summary" && (
							<DataTable
								caption="责任人进度与占比"
								columns={summaryColumns}
								data={summaryPage.rows}
								keyExtractor={(r) =>
									`${r.form_id}-${r.assignee_id ?? "unassigned"}`
								}
								sort={summarySort}
								onSortChange={(next) => {
									setSummarySort(next);
									setPagination(1, pageSize);
								}}
								pagination={summaryPage.pagination}
								onRowClick={
									onSelectAssignee && !includeFormBreakdown
										? (row) => onSelectAssignee(row.assignee_id)
										: undefined
								}
								emptyTitle={
									summarySearch.trim()
										? `没有匹配「${summarySearch.trim()}」的责任人`
										: "暂无责任人或问题汇总数据"
								}
							/>
						)}

						{/* Tab 2: 超期与时效 */}
						{dueStats && tableTab === "due" && (
							<DataTable
								caption="超期与时效"
								columns={dueColumns}
								data={duePage.rows}
								keyExtractor={(r) =>
									`${r.form_id}-${r.assignee_id ?? "unassigned"}`
								}
								pagination={duePage.pagination}
								emptyTitle="暂无责任人时效数据"
							/>
						)}

						{/* Tab 3: 按日汇总 */}
						{tableTab === "days" && (
							<DataTable
								caption="按日汇总"
								density="compact"
								columns={dayColumns}
								data={daysPage.rows}
								keyExtractor={(r) => r.date}
								pagination={daysPage.pagination}
								rowClassName={(row) =>
									row.created_count +
										row.partial_count +
										row.rectified_count +
										row.rejected_count ===
									0
										? "text-muted"
										: undefined
								}
								emptyTitle="所选区间内暂无按日汇总数据"
							/>
						)}

						{/* Tab 4: 责任人×日期矩阵 */}
						{tableTab === "matrix" && (
							<DataTable
								caption="责任人×日期推进矩阵"
								density="compact"
								horizontalPager
								columns={matrixColumns}
								data={matrixPage.rows}
								keyExtractor={(r) =>
									`${r.form_id}-${r.assignee_id ?? "unassigned"}`
								}
								pagination={matrixPage.pagination}
								emptyTitle="暂无责任人推进数据"
							/>
						)}

						{/* Tab 5: 按表单明细 */}
						{includeFormBreakdown && tableTab === "by_form" && (
							<DataTable
								caption="按表单明细"
								density="compact"
								columns={formColumns}
								data={formPage.rows}
								keyExtractor={(r) => `${r.date}-${r.form_id}`}
								pagination={formPage.pagination}
								emptyTitle="该日期区间内暂无表单动态记录"
							/>
						)}

						{/* Tab 6: 每日提交流水 */}
						{tableTab === "by_assignee" && (
							<DataTable
								caption="每日提交流水"
								density="compact"
								columns={flowColumns}
								data={flowPage.rows}
								keyExtractor={(r) =>
									`${r.date}-${r.form_id}-${r.assignee_id ?? r.assignee_name}-${r.assignee_label}`
								}
								pagination={flowPage.pagination}
								emptyTitle={
									dailyAssigneeSearch.trim()
										? `没有匹配「${dailyAssigneeSearch.trim()}」的流水`
										: "该日期区间内暂无责任人提交记录"
								}
							/>
						)}
					</div>
				</>
			)}
		</div>
	);
}

/** 汇总指标：小标签 + 大数字 + 底部说明（排版式，不用卡片）。 */
function Metric({
	label,
	foot,
	className,
	children,
}: {
	label: string;
	foot?: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div className={className}>
			<div className="text-[13px] text-muted">{label}</div>
			<div className="mt-1.5 flex flex-wrap items-baseline">{children}</div>
			{foot && <div className="mt-1.5 text-xs text-muted">{foot}</div>}
		</div>
	);
}

/** 对齐设计稿 .srch 的紧凑搜索框（高 34px，与明细维度标签行齐平）。 */
function CompactSearch({
	ariaLabel,
	placeholder,
	value,
	onChange,
	className,
}: {
	ariaLabel: string;
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
	className?: string;
}) {
	return (
		<label
			className={cn(
				"flex h-[34px] w-[210px] items-center gap-2 rounded-[10px] bg-paper-2 px-3 text-muted transition-colors focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--color-brand)]",
				className,
			)}
		>
			<Search className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
			<input
				type="text"
				aria-label={ariaLabel}
				placeholder={placeholder}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-[#8792a2]"
			/>
			{value && (
				<button
					type="button"
					aria-label="清除搜索"
					onClick={() => onChange("")}
					className="flex size-4 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-foreground"
				>
					<X className="size-3" strokeWidth={2} />
				</button>
			)}
		</label>
	);
}
