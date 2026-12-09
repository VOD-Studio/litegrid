import type { AssigneeReportRowDTO, DailyProgressReportDTO } from "@entities/form/model/types";
import { Card, Chip, Label, ProgressBar, SearchField, Switch, Tabs } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatLocalISODate, formatRelativeTime, offsetLocalISODate } from "@shared/lib/date";
import { formatPercent } from "@shared/lib/format";
import { DateRangePicker, type DateRangePreset } from "@shared/ui/DateRangePicker";
import { useListHighlight } from "@shared/ui/ListHighlight";
import { PageSkeleton } from "@shared/ui/Loading";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { ArrowDownUp, CalendarDays, FileSpreadsheet, FolderArchive } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { DailyProgressCharts } from "./DailyProgressCharts";

type RangePresetKey = "today" | "7d" | "14d" | "30d" | "all" | "custom";
type TableTabKey = "summary" | "due" | "days" | "matrix" | "by_form" | "by_assignee";
type SummarySortKey =
	| "contribution"
	| "rate"
	| "total"
	| "rectified"
	| "remaining"
	| "period_rectified";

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

export interface DailyProgressSectionProps {
	title?: string;
	subtitle?: string;
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	report?: DailyProgressReportDTO;
	isLoading: boolean;
	error?: Error | null;
	exportUrl: string;
	/** 可选回调：打开单表单完整明细与高清照片 ZIP 导出弹窗 */
	onOpenPackageExport?: () => void;
	/** 可选回调：点击责任人汇总行跳转到该责任人问题列表（null 表示未指派） */
	onSelectAssignee?: (assigneeId: string | null) => void;
	/** 是否展示「按表单明细」子表（跨表单全局报表开启，单表单关闭） */
	includeFormBreakdown?: boolean;
	/** 紧凑模式（嵌入表单详情概览页时减少外边距） */
	compact?: boolean;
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

/**
 * 每日工作进度与责任人占比统计区块（单表单概览与跨表单全局报表共用）：
 * 集成 Recharts 多视图图表、跨天去重 KPI、责任人进度与占总进度表、责任人×日期矩阵与 Excel 导出。
 */
export function DailyProgressSection({
	title = "每日完成进度",
	subtitle = "按日追踪新增与整改趋势、每人进度及占总进度比例，支持一键导出含图表的 Excel 报表",
	from,
	to,
	onRangeChange,
	report,
	isLoading,
	error,
	exportUrl,
	onOpenPackageExport,
	onSelectAssignee,
	includeFormBreakdown = false,
	compact = false,
}: DailyProgressSectionProps) {
	const [tableTab, setTableTab] = useState<TableTabKey>("summary");
	const [onlyActivePref, setOnlyActivePref] = useState<boolean | null>(null);
	const [summarySearch, setSummarySearch] = useState("");
	const [summarySort, setSummarySort] = useState<SummarySortKey>("contribution");
	const [summarySortAsc, setSummarySortAsc] = useState(false);
	const [dailyAssigneeSearch, setDailyAssigneeSearch] = useState("");

	const today = offsetLocalISODate(0);
	const allRangeStart = useMemo(
		() =>
			report?.earliest_issue_date
				? clampAllRangeStart(report.earliest_issue_date, today)
				: "",
		[report?.earliest_issue_date, today],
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

	// 超过一半日期无动态时默认折叠空白天，用户可随时一键展开全部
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

	const toggleSummarySort = (key: SummarySortKey) => {
		if (summarySort === key) {
			setSummarySortAsc((v) => !v);
		} else {
			setSummarySort(key);
			setSummarySortAsc(false);
		}
	};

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
			switch (summarySort) {
				case "rate":
					return r.completion_rate_pct;
				case "total":
					return r.progress.total;
				case "rectified":
					return r.progress.rectified;
				case "remaining":
					return r.progress.pending + r.progress.partial + r.progress.rejected;
				case "period_rectified":
					return r.period_rectified;
				default:
					return r.overall_contribution_pct;
			}
		};

		filtered.sort((a, b) => {
			const diff = getVal(b) - getVal(a);
			if (diff !== 0) return summarySortAsc ? -diff : diff;
			return b.progress.total - a.progress.total;
		});
		return filtered;
	}, [assigneeSummaries, summarySearch, summarySort, summarySortAsc, includeFormBreakdown]);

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

	const showEventDiffHint =
		periodSummary.rectified_count > 0 &&
		periodSummary.rectified_count !== periodSummary.net_rectified_count;

	const compactQuickOptions = useMemo(() => {
		const opts: Array<{ value: string; label: string }> = [
			{ value: "7d", label: "近 7 天" },
			{ value: "14d", label: "近 14 天" },
			{ value: "30d", label: "近 30 天" },
		];
		if (allRangeStart) opts.push({ value: "all", label: "全部周期" });
		return opts;
	}, [allRangeStart]);

	const handleCompactQuickChange = (key: string) => {
		if (key === "all" && allRangeStart) {
			onRangeChange(allRangeStart, today);
			return;
		}
		const preset = PRESETS.find((p) => p.key === key);
		if (preset) onRangeChange(offsetLocalISODate(preset.offsetDays), offsetLocalISODate(0));
	};

	const content = (
		<div className={compact ? "space-y-6" : "space-y-4"}>
			{compact ? (
				/* 单表单「进度」顶栏：日期范围 + 快捷范围 + 只看活跃日 + 导出本表单进度表 */
				<div className="flex flex-wrap items-center gap-2.5">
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
						onChange={handleCompactQuickChange}
						options={compactQuickOptions}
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
						<span aria-hidden="true" className="h-[18px] w-px bg-mist-2" />
						<a
							href={exportUrl}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:bg-mist hover:text-foreground"
						>
							<FileSpreadsheet className="size-4" />
							导出本表单进度表
						</a>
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
					</div>
				</div>
			) : (
				/* 头部标题 + 快捷日期筛选 + 导出入口 */
				<div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
					<div className="space-y-0.5">
						<div className="flex flex-wrap items-center gap-2">
							<CalendarDays className="size-4 text-muted" />
							<h2 className="text-sm font-semibold text-foreground">{title}</h2>
							{report && (
								<Chip size="sm" variant="soft" color="default">
									{report.from} ~ {report.to}
								</Chip>
							)}
							{report && days.length > 0 && (
								<span className="text-[11px] text-muted tabular-nums">
									活跃 {activeDayCount}/{days.length} 天
								</span>
							)}
						</div>
						<p className="text-xs text-muted">{subtitle}</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<div className="inline-flex rounded-xl bg-surface-secondary p-0.5">
							{PRESETS.map((p) => {
								const isActive = activePreset === p.key;
								return (
									<button
										key={p.key}
										type="button"
										onClick={() =>
											onRangeChange(
												offsetLocalISODate(p.offsetDays),
												offsetLocalISODate(0),
											)
										}
										className={cn(
											"rounded-lg px-2.5 py-1 text-xs font-medium transition",
											isActive
												? "bg-white text-foreground shadow-2xs"
												: "text-muted hover:text-foreground",
										)}
									>
										{p.label}
									</button>
								);
							})}
							{allRangeStart && (
								<button
									type="button"
									onClick={() => onRangeChange(allRangeStart, today)}
									className={cn(
										"rounded-lg px-2.5 py-1 text-xs font-medium transition",
										activePreset === "all"
											? "bg-white text-foreground shadow-2xs"
											: "text-muted hover:text-foreground",
									)}
								>
									全部周期
								</button>
							)}
						</div>

						<DateRangePicker
							value={{ from, to }}
							onChange={(r) => onRangeChange(r.from, r.to)}
							presets={rangePresets}
							min={allRangeStart || undefined}
							max={today}
						/>

						<a
							href={exportUrl}
							className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-brand px-3 text-xs font-medium text-white transition hover:bg-brand-deep"
						>
							<FileSpreadsheet className="size-3.5" />
							导出进度报表 (.xlsx)
						</a>

						{onOpenPackageExport && (
							<button
								type="button"
								onClick={onOpenPackageExport}
								className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-paper px-3 text-xs font-medium text-foreground transition hover:bg-surface-secondary"
							>
								<FolderArchive className="size-3.5 text-accent" />
								导出明细与图 (.zip)
							</button>
						)}
					</div>
				</div>
			)}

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

			{isLoading ? (
				<PageSkeleton variant="report" label="正在统计进度与占比" />
			) : error ? (
				<div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-6 text-center text-xs text-danger">
					{error.message || "加载每日进度失败"}
				</div>
			) : days.length === 0 ? (
				<div className="rounded-xl border border-dashed border-border py-10 text-center text-xs text-muted">
					所选日期区间内暂无统计数据
				</div>
			) : (
				<>
					{/* Recharts 交互式图表区 */}
					<div
						className={
							compact
								? "rounded-2xl bg-paper p-5"
								: "rounded-xl bg-surface-secondary/35 p-3.5"
						}
					>
						<DailyProgressCharts
							overall={overall}
							days={days}
							assigneeSummaries={assigneeSummaries}
							includeFormBreakdown={includeFormBreakdown}
							onlyActiveDays={onlyActiveDays}
							onToggleOnlyActiveDays={() => setOnlyActivePref(!onlyActiveDays)}
							activeDayCount={activeDayCount}
						/>
					</div>

					{/* 多维明细表 */}
					<div className="space-y-2.5">
						<Tabs
							selectedKey={tableTab}
							onSelectionChange={(k) => setTableTab(String(k) as TableTabKey)}
						>
							<Tabs.ListContainer>
								<Tabs.List aria-label="进度明细维度">
									<Tabs.Tab id="summary">
										责任人进度与占比（{assigneeSummaries.length}）
										<Tabs.Indicator />
									</Tabs.Tab>
									{dueStats && (
										<Tabs.Tab id="due">
											超期与时效
											{dueStats.overdue_count > 0 && (
												<span className="num text-st-rej-fg">
													（{dueStats.overdue_count}）
												</span>
											)}
											<Tabs.Indicator />
										</Tabs.Tab>
									)}
									<Tabs.Tab id="days">
										按日汇总（{visibleDaysDesc.length} 天）
										<Tabs.Indicator />
									</Tabs.Tab>
									<Tabs.Tab id="matrix">
										责任人×日期矩阵
										<Tabs.Indicator />
									</Tabs.Tab>
									{includeFormBreakdown && (
										<Tabs.Tab id="by_form">
											按表单明细（{byForm.length}）
											<Tabs.Indicator />
										</Tabs.Tab>
									)}
									<Tabs.Tab id="by_assignee">
										每日提交流水（{byAssignee.length}）
										<Tabs.Indicator />
									</Tabs.Tab>
								</Tabs.List>
							</Tabs.ListContainer>

							{/* Tab 1: 责任人进度与占总进度汇总 */}
							<Tabs.Panel id="summary" className="space-y-2.5 pt-2.5">
								{assigneeSummaries.length === 0 ? (
									<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
										暂无责任人或问题汇总数据
									</p>
								) : (
									<>
										<div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
											<span>
												<strong className="font-medium text-foreground">
													占总进度
												</strong>{" "}
												= 个人完全整改 ÷ 全部总题数（全员合计 ={" "}
												<span className="font-semibold text-st-ok-fg tabular-nums">
													{formatPercent(overallRatePct)}
												</span>
												）；点击表头可排序
											</span>
											<SearchField
												aria-label="筛选责任人"
												value={summarySearch}
												onChange={setSummarySearch}
												className="w-full sm:w-52"
											>
												<SearchField.Group>
													<SearchField.SearchIcon />
													<SearchField.Input placeholder="搜索姓名/标签…" />
													<SearchField.ClearButton />
												</SearchField.Group>
											</SearchField>
										</div>

										<TableScroll className="max-h-96">
											<table className="w-full min-w-[820px] border-collapse text-left text-xs">
												<thead className="sticky top-0 z-10 bg-surface-secondary text-[11px] font-medium text-muted">
													<tr className="border-b border-border">
														<th className="px-3.5 py-2.5">责任人</th>
														{includeFormBreakdown && (
															<th className="px-3 py-2.5">
																所属表单
															</th>
														)}
														<th className="px-2.5 py-2.5 text-right">
															<SortHeaderBtn
																active={summarySort === "total"}
																onClick={() =>
																	toggleSummarySort("total")
																}
															>
																总题数
															</SortHeaderBtn>
														</th>
														<th className="px-2.5 py-2.5 text-right">
															<SortHeaderBtn
																active={summarySort === "rectified"}
																onClick={() =>
																	toggleSummarySort("rectified")
																}
															>
																完全整改
															</SortHeaderBtn>
														</th>
														<th className="px-2.5 py-2.5 text-right">
															部分
														</th>
														<th className="px-2.5 py-2.5 text-right">
															<SortHeaderBtn
																active={summarySort === "remaining"}
																onClick={() =>
																	toggleSummarySort("remaining")
																}
															>
																待改/退回
															</SortHeaderBtn>
														</th>
														<th className="w-36 px-3 py-2.5">
															<SortHeaderBtn
																active={summarySort === "rate"}
																onClick={() =>
																	toggleSummarySort("rate")
																}
																align="left"
															>
																个人完成率
															</SortHeaderBtn>
														</th>
														<th className="px-2.5 py-2.5 text-right">
															任务占比
														</th>
														<th className="px-2.5 py-2.5 text-right">
															<SortHeaderBtn
																active={
																	summarySort === "contribution"
																}
																onClick={() =>
																	toggleSummarySort(
																		"contribution",
																	)
																}
															>
																占总进度
															</SortHeaderBtn>
														</th>
														<th className="px-2.5 py-2.5 text-right">
															占已完成
														</th>
														<th className="px-2.5 py-2.5 text-right">
															<SortHeaderBtn
																active={
																	summarySort ===
																	"period_rectified"
																}
																onClick={() =>
																	toggleSummarySort(
																		"period_rectified",
																	)
																}
															>
																区间完成
															</SortHeaderBtn>
														</th>
														<th className="px-3.5 py-2.5 text-right">
															最近提交
														</th>
													</tr>
												</thead>
												<tbody className="divide-y divide-border tabular-nums">
													{visibleSummaries.map((row) => {
														const clickable = Boolean(
															onSelectAssignee &&
																!includeFormBreakdown,
														);
														return (
															<tr
																data-hl-item=""
																key={`${row.form_id}-${row.assignee_id ?? "unassigned"}`}
																onClick={
																	clickable
																		? () =>
																				onSelectAssignee?.(
																					row.assignee_id,
																				)
																		: undefined
																}
																className={cn(
																	"transition-colors",
																	clickable && "cursor-pointer",
																)}
															>
																<td className="px-3.5 py-2 font-medium text-foreground">
																	<span>
																		{row.assignee_name ||
																			"未指派"}
																	</span>
																	{row.assignee_label && (
																		<span className="ml-1.5 text-[11px] font-normal text-muted">
																			{row.assignee_label}
																		</span>
																	)}
																</td>
																{includeFormBreakdown && (
																	<td className="max-w-[160px] truncate px-3 py-2 text-muted">
																		{row.form_title}
																	</td>
																)}
																<td className="px-2.5 py-2 text-right text-foreground">
																	{row.progress.total}
																</td>
																<td className="px-2.5 py-2 text-right font-medium text-st-ok-fg">
																	{row.progress.rectified}
																</td>
																<td className="px-2.5 py-2 text-right text-accent">
																	{row.progress.partial || "—"}
																</td>
																<td className="px-2.5 py-2 text-right text-muted">
																	{row.progress.pending}
																	{row.progress.rejected > 0 && (
																		<span className="ml-1 font-medium text-danger">
																			/退
																			{row.progress.rejected}
																		</span>
																	)}
																</td>
																<td className="px-3 py-2">
																	<div className="flex items-center gap-2">
																		<ProgressBar
																			aria-label={`${row.assignee_name} 完成率`}
																			value={
																				row.completion_rate_pct
																			}
																			size="sm"
																			color={
																				row.progress.total >
																					0 &&
																				row.progress
																					.rectified ===
																					row.progress
																						.total
																					? "success"
																					: "accent"
																			}
																			className="flex-1"
																		>
																			<ProgressBar.Track>
																				<ProgressBar.Fill />
																			</ProgressBar.Track>
																		</ProgressBar>
																		<span className="w-11 text-right text-[11px] text-foreground">
																			{formatPercent(
																				row.completion_rate_pct,
																			)}
																		</span>
																	</div>
																</td>
																<td className="px-2.5 py-2 text-right text-muted">
																	{formatPercent(
																		row.task_share_pct,
																	)}
																</td>
																<td className="px-2.5 py-2 text-right font-semibold text-st-ok-fg">
																	{formatPercent(
																		row.overall_contribution_pct,
																	)}
																</td>
																<td className="px-2.5 py-2 text-right text-foreground">
																	{formatPercent(
																		row.completed_share_pct,
																	)}
																</td>
																<td className="px-2.5 py-2 text-right text-st-ok-fg">
																	{row.period_rectified
																		? `+${row.period_rectified}`
																		: "—"}
																</td>
																<td className="px-3.5 py-2 text-right text-[11px] text-muted">
																	{formatRelativeTime(
																		row.latest_submitted_at,
																	)}
																</td>
															</tr>
														);
													})}
												</tbody>
												<tfoot className="sticky bottom-0 border-t-2 border-border bg-surface-secondary/95 font-semibold text-foreground tabular-nums">
													<tr>
														<td className="px-3.5 py-2">
															合计（{assigneeSummaries.length}）
														</td>
														{includeFormBreakdown && (
															<td className="px-3 py-2 text-muted">
																—
															</td>
														)}
														<td className="px-2.5 py-2 text-right">
															{overall.total}
														</td>
														<td className="px-2.5 py-2 text-right text-st-ok-fg">
															{overall.rectified}
														</td>
														<td className="px-2.5 py-2 text-right text-accent">
															{overall.partial || "—"}
														</td>
														<td className="px-2.5 py-2 text-right text-muted">
															{overall.pending}
															{overall.rejected > 0 && (
																<span className="ml-1 text-danger">
																	/退{overall.rejected}
																</span>
															)}
														</td>
														<td className="px-3 py-2 text-right text-[11px]">
															总计 {formatPercent(overallRatePct)}
														</td>
														<td className="px-2.5 py-2 text-right">
															{overall.total > 0 ? "100%" : "0%"}
														</td>
														<td className="px-2.5 py-2 text-right text-st-ok-fg">
															{formatPercent(overallRatePct)}
														</td>
														<td className="px-2.5 py-2 text-right">
															{overall.rectified > 0 ? "100%" : "0%"}
														</td>
														<td className="px-2.5 py-2 text-right text-st-ok-fg">
															{periodSummary.rectified_count > 0
																? `+${periodSummary.rectified_count}`
																: "—"}
														</td>
														<td className="px-3.5 py-2 text-right text-muted">
															—
														</td>
													</tr>
												</tfoot>
											</table>
										</TableScroll>
									</>
								)}
							</Tabs.Panel>

							{dueStats && (
								<Tabs.Panel id="due" className="space-y-2.5 pt-2.5">
									<p className="text-[11px] text-muted">
										按问题当前状态统计，不受上方日期范围影响；平均整改天数 =
										下发到完全整改
									</p>
									<TableScroll className="max-h-96">
										<table className="w-full min-w-[720px] border-collapse text-left text-xs">
											<thead className="sticky top-0 z-10 bg-surface-secondary text-[11px] font-medium text-muted">
												<tr className="border-b border-border">
													<th className="px-3.5 py-2.5">责任人</th>
													{includeFormBreakdown && (
														<th className="px-3 py-2.5">所属表单</th>
													)}
													<th className="w-40 px-3 py-2.5">未完成构成</th>
													<th className="px-2.5 py-2.5 text-right">
														未完成
													</th>
													<th className="px-2.5 py-2.5 text-right">
														已超期
													</th>
													<th className="px-2.5 py-2.5 text-right">
														3 天内到期
													</th>
													<th className="px-2.5 py-2.5 text-right">
														平均整改天数
													</th>
													<th className="px-3.5 py-2.5 text-right">
														最久未整改
													</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-border tabular-nums">
												{dueRows.map((row) => {
													const open =
														row.progress.total - row.progress.rectified;
													const d = row.due_stats;
													const oldest = d.oldest_open_at
														? Math.max(
																0,
																Math.floor(
																	(Date.now() -
																		new Date(
																			d.oldest_open_at,
																		).getTime()) /
																		86_400_000,
																),
															)
														: null;
													const pct = (n: number) =>
														open ? `${(n / open) * 100}%` : "0%";
													return (
														<tr
															data-hl-item=""
															key={`${row.form_id}-${row.assignee_id ?? "unassigned"}`}
														>
															<td className="px-3.5 py-2 font-medium text-foreground">
																{row.assignee_name || "未指派"}
																{row.assignee_label && (
																	<span className="ml-1.5 text-[11px] font-normal text-muted">
																		{row.assignee_label}
																	</span>
																)}
															</td>
															{includeFormBreakdown && (
																<td className="max-w-[160px] truncate px-3 py-2 text-muted">
																	{row.form_title}
																</td>
															)}
															<td className="px-3 py-2">
																<span
																	className="flex h-2 overflow-hidden rounded-full bg-mist"
																	aria-hidden="true"
																>
																	<span
																		className="h-full bg-st-rej"
																		style={{
																			width: pct(
																				d.overdue_count,
																			),
																		}}
																	/>
																	<span
																		className="h-full bg-st-part"
																		style={{
																			width: pct(
																				d.due_soon_count,
																			),
																		}}
																	/>
																</span>
															</td>
															<td className="px-2.5 py-2 text-right text-foreground">
																{open}
															</td>
															<td
																className={cn(
																	"px-2.5 py-2 text-right",
																	d.overdue_count > 0
																		? "font-semibold text-st-rej-fg"
																		: "text-muted",
																)}
															>
																{d.overdue_count || "—"}
															</td>
															<td className="px-2.5 py-2 text-right text-st-part-fg">
																{d.due_soon_count || "—"}
															</td>
															<td className="px-2.5 py-2 text-right text-foreground">
																{d.avg_rectify_days !== null
																	? `${d.avg_rectify_days.toFixed(1)} 天`
																	: "—"}
															</td>
															<td
																className={cn(
																	"px-3.5 py-2 text-right",
																	oldest !== null && oldest > 7
																		? "text-st-rej-fg"
																		: "text-muted",
																)}
															>
																{oldest !== null
																	? `${oldest} 天`
																	: "—"}
															</td>
														</tr>
													);
												})}
											</tbody>
										</table>
									</TableScroll>
								</Tabs.Panel>
							)}

							{/* Tab 2: 按日汇总 */}
							<Tabs.Panel id="days" className="space-y-2 pt-2.5">
								{days.length > activeDayCount && activeDayCount > 0 && (
									<div className="flex items-center justify-between text-[11px] text-muted">
										<span>
											{onlyActiveDays
												? `已隐藏 ${days.length - activeDayCount} 个无动态日期`
												: `正在展示全部 ${days.length} 天`}
										</span>
										<button
											type="button"
											onClick={() => setOnlyActivePref(!onlyActiveDays)}
											className="font-medium text-accent hover:underline"
										>
											{onlyActiveDays ? "展开全部日期" : "仅看有动态日期"}
										</button>
									</div>
								)}
								<TableScroll className="max-h-80">
									<table className="w-full min-w-[680px] border-collapse text-left text-xs">
										<thead className="sticky top-0 bg-surface-secondary text-[11px] font-medium text-muted">
											<tr className="border-b border-border">
												<th className="px-3.5 py-2.5">日期</th>
												<th className="px-3 py-2.5 text-right">新增</th>
												<th className="px-3 py-2.5 text-right">部分整改</th>
												<th className="px-3 py-2.5 text-right">完全整改</th>
												<th className="px-3 py-2.5 text-right">净达标</th>
												<th className="px-3 py-2.5 text-right">退回</th>
												<th className="px-3 py-2.5 text-right">
													剩余待闭环
												</th>
												<th className="px-3 py-2.5 text-right">
													累计完成/总数
												</th>
												<th className="w-36 px-3.5 py-2.5">累计完成率</th>
											</tr>
										</thead>
										<tbody className="divide-y divide-border tabular-nums">
											{visibleDaysDesc.map((row) => {
												const ratePct =
													row.completion_rate_pct ?? row.completion_rate;
												const remaining =
													row.remaining_count ??
													Math.max(
														0,
														row.cumulative_total -
															row.cumulative_rectified,
													);
												return (
													<tr data-hl-item="" key={row.date}>
														<td className="px-3.5 py-2 font-medium text-foreground">
															{row.date}
														</td>
														<td className="px-3 py-2 text-right text-muted">
															{row.created_count || "—"}
														</td>
														<td className="px-3 py-2 text-right font-medium text-accent">
															{row.partial_count || "—"}
														</td>
														<td className="px-3 py-2 text-right font-medium text-st-ok-fg">
															{row.rectified_count || "—"}
														</td>
														<td className="px-3 py-2 text-right text-brand">
															{row.net_rectified_count || "—"}
														</td>
														<td className="px-3 py-2 text-right text-danger">
															{row.rejected_count || "—"}
														</td>
														<td className="px-3 py-2 text-right text-muted">
															{remaining}
														</td>
														<td className="px-3 py-2 text-right text-foreground">
															{row.cumulative_rectified} /{" "}
															{row.cumulative_total}
														</td>
														<td className="px-3.5 py-2">
															<div className="flex items-center gap-2">
																<ProgressBar
																	aria-label={`${row.date} 完成率`}
																	value={ratePct}
																	size="sm"
																	color={
																		row.cumulative_total > 0 &&
																		row.cumulative_rectified ===
																			row.cumulative_total
																			? "success"
																			: "accent"
																	}
																	className="flex-1"
																>
																	<ProgressBar.Track>
																		<ProgressBar.Fill />
																	</ProgressBar.Track>
																</ProgressBar>
																<span className="w-11 text-right text-[11px] text-muted">
																	{formatPercent(ratePct)}
																</span>
															</div>
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</TableScroll>
							</Tabs.Panel>

							{/* Tab 3: 责任人×日期推进矩阵 */}
							<Tabs.Panel id="matrix" className="space-y-2 pt-2.5">
								{assigneeSummaries.length === 0 ? (
									<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
										暂无责任人推进数据
									</p>
								) : (
									<>
										<p className="text-[11px] text-muted">
											单元格数字为当日
											<strong className="text-st-ok-fg">完全整改</strong>
											题数（蓝色小标为当日部分整改），与导出 Excel
											的「责任人×日期矩阵」工作表一致。
										</p>
										<TableScroll className="max-h-96">
											<table className="w-full border-collapse text-left text-xs tabular-nums">
												<thead className="sticky top-0 z-10 bg-surface-secondary text-[11px] font-medium text-muted">
													<tr className="border-b border-border">
														<th className="sticky left-0 z-20 min-w-[120px] border-r border-border bg-surface-secondary px-3 py-2.5">
															责任人
														</th>
														{matrixModel.dates.map((d) => (
															<th
																key={d}
																className="min-w-[54px] px-2 py-2.5 text-center"
															>
																{d.slice(5)}
															</th>
														))}
														<th className="border-l border-border px-2.5 py-2.5 text-right">
															区间完成
														</th>
														<th className="px-2.5 py-2.5 text-right">
															当前完成
														</th>
														<th className="px-3 py-2.5 text-right">
															占总进度
														</th>
													</tr>
												</thead>
												<tbody className="divide-y divide-border">
													{assigneeSummaries.map((s) => {
														const rk = assigneeMatrixKey(
															s.form_id,
															s.assignee_id,
															s.assignee_name,
															s.assignee_label,
														);
														return (
															<tr
																data-hl-item=""
																key={`${s.form_id}-${s.assignee_id ?? "unassigned"}`}
																className="hover:bg-surface-secondary/40"
															>
																<td className="sticky left-0 z-10 border-r border-border bg-white px-3 py-2 font-medium text-foreground">
																	<div className="truncate">
																		{s.assignee_name ||
																			"未指派"}
																		{s.assignee_label && (
																			<span className="ml-1 text-[10px] font-normal text-muted">
																				{s.assignee_label}
																			</span>
																		)}
																	</div>
																	{includeFormBreakdown && (
																		<div className="max-w-[130px] truncate text-[10px] font-normal text-muted">
																			{s.form_title}
																		</div>
																	)}
																</td>
																{matrixModel.dates.map((d) => {
																	const cell =
																		matrixModel.cellMap.get(
																			`${rk}|${d}`,
																		);
																	const rect = cell?.rect ?? 0;
																	const part = cell?.part ?? 0;
																	const tone =
																		rect >= 5
																			? "bg-st-ok text-white"
																			: rect >= 3
																				? "bg-st-ok text-white"
																				: rect >= 1
																					? "bg-st-ok-soft text-st-ok-fg"
																					: part > 0
																						? "bg-st-part-soft text-st-part-fg"
																						: "text-muted";
																	return (
																		<td
																			key={d}
																			className="px-1.5 py-1.5 text-center"
																		>
																			{rect > 0 ||
																			part > 0 ? (
																				<span
																					className={cn(
																						"inline-flex min-w-[30px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-medium",
																						tone,
																					)}
																					title={`${d}：完全整改 ${rect}，部分整改 ${part}`}
																				>
																					{rect > 0
																						? rect
																						: `部${part}`}
																					{rect > 0 &&
																						part >
																							0 && (
																							<span className="ml-0.5 text-[9px] opacity-80">
																								+
																								{
																									part
																								}
																							</span>
																						)}
																				</span>
																			) : (
																				<span className="text-[11px] text-muted">
																					·
																				</span>
																			)}
																		</td>
																	);
																})}
																<td className="border-l border-border px-2.5 py-2 text-right font-medium text-st-ok-fg">
																	{s.period_rectified || "—"}
																</td>
																<td className="px-2.5 py-2 text-right text-foreground">
																	{s.progress.rectified}/
																	{s.progress.total}
																</td>
																<td className="px-3 py-2 text-right font-semibold text-st-ok-fg">
																	{formatPercent(
																		s.overall_contribution_pct,
																	)}
																</td>
															</tr>
														);
													})}
												</tbody>
												<tfoot className="sticky bottom-0 border-t-2 border-border bg-surface-secondary/95 font-semibold text-foreground">
													<tr>
														<td className="sticky left-0 z-20 border-r border-border bg-surface-secondary px-3 py-2">
															当日合计
														</td>
														{matrixModel.dates.map((d) => {
															const ct = matrixModel.colTotals.get(d);
															return (
																<td
																	key={d}
																	className="px-2 py-2 text-center text-[11px] text-st-ok-fg"
																>
																	{ct?.rect || "—"}
																</td>
															);
														})}
														<td className="border-l border-border px-2.5 py-2 text-right text-st-ok-fg">
															{periodSummary.rectified_count}
														</td>
														<td className="px-2.5 py-2 text-right">
															{overall.rectified}/{overall.total}
														</td>
														<td className="px-3 py-2 text-right text-st-ok-fg">
															{formatPercent(overallRatePct)}
														</td>
													</tr>
												</tfoot>
											</table>
										</TableScroll>
									</>
								)}
							</Tabs.Panel>

							{includeFormBreakdown && (
								<Tabs.Panel id="by_form" className="pt-2.5">
									{byForm.length === 0 ? (
										<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
											该日期区间内暂无表单动态记录
										</p>
									) : (
										<TableScroll className="max-h-80">
											<table className="w-full min-w-[540px] border-collapse text-left text-xs">
												<thead className="sticky top-0 bg-surface-secondary text-[11px] font-medium text-muted">
													<tr className="border-b border-border">
														<th className="px-3.5 py-2.5">日期</th>
														<th className="px-3 py-2.5">表单</th>
														<th className="px-3 py-2.5 text-right">
															新增
														</th>
														<th className="px-3 py-2.5 text-right">
															部分整改
														</th>
														<th className="px-3 py-2.5 text-right">
															完全整改
														</th>
														<th className="px-3.5 py-2.5 text-right">
															退回
														</th>
													</tr>
												</thead>
												<tbody className="divide-y divide-border tabular-nums">
													{byForm.map((row) => (
														<tr
															data-hl-item=""
															key={`${row.date}-${row.form_id}`}
														>
															<td className="px-3.5 py-2 text-muted">
																{row.date}
															</td>
															<td className="max-w-[220px] truncate px-3 py-2 font-medium text-foreground">
																{row.form_title}
															</td>
															<td className="px-3 py-2 text-right text-muted">
																{row.created_count || "—"}
															</td>
															<td className="px-3 py-2 text-right font-medium text-accent">
																{row.partial_count || "—"}
															</td>
															<td className="px-3 py-2 text-right font-medium text-st-ok-fg">
																{row.rectified_count || "—"}
															</td>
															<td className="px-3.5 py-2 text-right text-danger">
																{row.rejected_count || "—"}
															</td>
														</tr>
													))}
												</tbody>
											</table>
										</TableScroll>
									)}
								</Tabs.Panel>
							)}

							{/* Tab 5: 按责任人每日提交流水 */}
							<Tabs.Panel id="by_assignee" className="space-y-2.5 pt-2.5">
								{byAssignee.length === 0 ? (
									<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
										该日期区间内暂无责任人提交记录
									</p>
								) : (
									<>
										<div className="flex justify-end">
											<SearchField
												aria-label="筛选责任人流水"
												value={dailyAssigneeSearch}
												onChange={setDailyAssigneeSearch}
												className="w-full sm:w-56"
											>
												<SearchField.Group>
													<SearchField.SearchIcon />
													<SearchField.Input placeholder="按日期或姓名筛选…" />
													<SearchField.ClearButton />
												</SearchField.Group>
											</SearchField>
										</div>
										<TableScroll className="max-h-80">
											<table className="w-full min-w-[540px] border-collapse text-left text-xs">
												<thead className="sticky top-0 bg-surface-secondary text-[11px] font-medium text-muted">
													<tr className="border-b border-border">
														<th className="px-3.5 py-2.5">日期</th>
														{includeFormBreakdown && (
															<th className="px-3 py-2.5">表单</th>
														)}
														<th className="px-3 py-2.5">责任人</th>
														<th className="px-3 py-2.5 text-right">
															部分整改
														</th>
														<th className="px-3 py-2.5 text-right">
															完全整改
														</th>
														<th className="px-3.5 py-2.5 text-right">
															退回
														</th>
													</tr>
												</thead>
												<tbody className="divide-y divide-border tabular-nums">
													{filteredDailyAssignee.map((row) => (
														<tr
															data-hl-item=""
															key={`${row.date}-${row.form_id}-${row.assignee_id ?? row.assignee_name}-${row.assignee_label}`}
														>
															<td className="px-3.5 py-2 text-muted">
																{row.date}
															</td>
															{includeFormBreakdown && (
																<td className="max-w-[180px] truncate px-3 py-2 text-muted">
																	{row.form_title}
																</td>
															)}
															<td className="px-3 py-2 font-medium text-foreground">
																{row.assignee_name || "未指派"}
																{row.assignee_label && (
																	<span className="ml-1.5 font-normal text-muted">
																		{row.assignee_label}
																	</span>
																)}
															</td>
															<td className="px-3 py-2 text-right font-medium text-accent">
																{row.partial_count || "—"}
															</td>
															<td className="px-3 py-2 text-right font-medium text-st-ok-fg">
																{row.rectified_count || "—"}
															</td>
															<td className="px-3.5 py-2 text-right text-danger">
																{row.rejected_count || "—"}
															</td>
														</tr>
													))}
												</tbody>
											</table>
										</TableScroll>
									</>
								)}
							</Tabs.Panel>
						</Tabs>
					</div>
				</>
			)}
		</div>
	);

	return compact ? content : <Card className="overflow-hidden p-5">{content}</Card>;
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

/** 明细表的滚动容器：覆盖式滑块、表头下方渐隐，表体行带悬停滑块。 */
function TableScroll({ className, children }: { className: string; children: ReactNode }) {
	const ref = useListHighlight<HTMLDivElement>();
	return (
		<ScrollArea
			orientation="both"
			className={cn("rounded-xl", className)}
			viewportRef={ref}
			viewportProps={{ className: "lg-hl !p-0 [--hl-radius:0px]" }}
			fadeTopOffset={36}
		>
			{children}
		</ScrollArea>
	);
}

function SortHeaderBtn({
	children,
	active,
	onClick,
	align = "right",
}: {
	children: React.ReactNode;
	active: boolean;
	onClick: () => void;
	align?: "left" | "right";
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"inline-flex items-center gap-1 transition hover:text-foreground",
				align === "right" && "ml-auto justify-end",
				active && "font-semibold text-foreground",
			)}
		>
			{children}
			<ArrowDownUp className={cn("size-3", active ? "text-foreground" : "opacity-40")} />
		</button>
	);
}
