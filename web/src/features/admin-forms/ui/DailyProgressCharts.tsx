import type {
	AssigneeReportRowDTO,
	DailyProgressRowDTO,
	ProgressDTO,
} from "@entities/form/model/types";
import { Tabs } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatPercent } from "@shared/lib/format";
import { useMemo, useState } from "react";
import {
	Area,
	AreaChart,
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	ComposedChart,
	Line,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

const STATUS_COLORS = {
	rectified: "#10b981",
	partial: "#3b82f6",
	rejected: "#f43f5e",
	pending: "#cbd5e1",
	created: "#a1a1aa",
	rate: "#0f766e",
	remaining: "#f59e0b",
} as const;

const ASSIGNEE_PALETTE = [
	"#10b981",
	"#3b82f6",
	"#0d9488",
	"#6366f1",
	"#f59e0b",
	"#06b6d4",
	"#8b5cf6",
	"#ec4899",
	"#84cc16",
	"#64748b",
] as const;

const UNFINISHED_SLICE_COLOR = "#e4e4e7";
const INITIAL_CHART_DIM = { width: 640, height: 260 };

type ChartViewKey = "trend" | "cumulative" | "share" | "assignee_bar";
type ShareMetric = "overall" | "completed" | "task";
type BarMetric = "count" | "overall_pct" | "rate_pct";
type BarSort = "contribution" | "rate" | "total" | "pending";

export interface DailyProgressChartsProps {
	overall: ProgressDTO;
	days: DailyProgressRowDTO[];
	assigneeSummaries: AssigneeReportRowDTO[];
	includeFormBreakdown?: boolean;
	onlyActiveDays: boolean;
	onToggleOnlyActiveDays: () => void;
	activeDayCount: number;
}

interface TooltipPayloadItem {
	name?: string;
	value?: number | string;
	color?: string;
	dataKey?: string;
	payload?: Record<string, unknown>;
}

interface CustomTooltipProps {
	active?: boolean;
	label?: string | number;
	payload?: TooltipPayloadItem[];
}

function formatAssigneeShortName(row: AssigneeReportRowDTO, includeForm: boolean): string {
	const base = row.assignee_label
		? `${row.assignee_name}·${row.assignee_label}`
		: row.assignee_name || "未指派";
	if (!includeForm || !row.form_title) return base;
	const formShort = row.form_title.length > 6 ? `${row.form_title.slice(0, 6)}…` : row.form_title;
	return `${base} (${formShort})`;
}

function TrendTooltip({ active, payload }: CustomTooltipProps) {
	if (!active || !payload || payload.length === 0) return null;
	const raw = payload[0]?.payload as (DailyProgressRowDTO & { shortDate: string }) | undefined;
	if (!raw) return null;
	return (
		<div className="min-w-[184px] rounded-xl border border-border bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs">
			<p className="mb-2 border-b border-border pb-1.5 font-semibold text-foreground tabular-nums">
				{raw.date}
			</p>
			<div className="space-y-1 tabular-nums">
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-emerald-500" />
						完全整改
					</span>
					<span className="font-medium text-emerald-600">{raw.rectified_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-blue-500" />
						部分整改
					</span>
					<span className="font-medium text-blue-600">{raw.partial_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-rose-500" />
						退回重改
					</span>
					<span className="font-medium text-rose-600">{raw.rejected_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-zinc-400" />
						当日新增
					</span>
					<span className="font-medium text-foreground">{raw.created_count}</span>
				</div>
				<div className="mt-1.5 border-t border-border pt-1.5">
					<div className="flex items-center justify-between gap-4">
						<span className="text-muted">累计完成</span>
						<span className="font-semibold text-foreground">
							{raw.cumulative_rectified} / {raw.cumulative_total}
						</span>
					</div>
					<div className="flex items-center justify-between gap-4">
						<span className="text-muted">累计完成率</span>
						<span className="font-semibold text-teal-700">
							{formatPercent(raw.completion_rate_pct ?? raw.completion_rate)}
						</span>
					</div>
				</div>
			</div>
		</div>
	);
}

function CumulativeTooltip({ active, payload }: CustomTooltipProps) {
	if (!active || !payload || payload.length === 0) return null;
	const raw = payload[0]?.payload as DailyProgressRowDTO | undefined;
	if (!raw) return null;
	const remaining =
		raw.remaining_count ?? Math.max(0, raw.cumulative_total - raw.cumulative_rectified);
	return (
		<div className="min-w-[180px] rounded-xl border border-border bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs">
			<p className="mb-2 border-b border-border pb-1.5 font-semibold text-foreground tabular-nums">
				{raw.date}
			</p>
			<div className="space-y-1 tabular-nums">
				<div className="flex items-center justify-between gap-4">
					<span className="text-muted">累计问题总数</span>
					<span className="font-medium text-foreground">{raw.cumulative_total}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="text-muted">累计完全整改</span>
					<span className="font-medium text-emerald-600">{raw.cumulative_rectified}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="text-muted">剩余待闭环</span>
					<span className="font-medium text-amber-600">{remaining}</span>
				</div>
				<div className="flex items-center justify-between gap-4 border-t border-border pt-1.5">
					<span className="text-muted">当日净达标 / 完成率</span>
					<span className="font-semibold text-teal-700">
						+{raw.net_rectified_count ?? 0} ·{" "}
						{formatPercent(raw.completion_rate_pct ?? raw.completion_rate)}
					</span>
				</div>
			</div>
		</div>
	);
}

function PieSliceTooltip({ active, payload }: CustomTooltipProps) {
	if (!active || !payload || payload.length === 0) return null;
	const item = payload[0]?.payload as
		| { name: string; value: number; pct: number; color: string; hint?: string }
		| undefined;
	if (!item) return null;
	return (
		<div className="rounded-xl border border-border bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xs tabular-nums">
			<div className="flex items-center gap-1.5 font-semibold text-foreground">
				<span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
				<span>{item.name}</span>
			</div>
			<p className="mt-1 text-muted">
				数量 <span className="font-medium text-foreground">{item.value}</span> 题 · 占比{" "}
				<span className="font-semibold text-foreground">{formatPercent(item.pct)}</span>
			</p>
			{item.hint && <p className="mt-0.5 text-[11px] text-muted">{item.hint}</p>}
		</div>
	);
}

interface AssigneeBarDatum {
	label: string;
	fullName: string;
	formTitle: string;
	total: number;
	rectified: number;
	partial: number;
	rejected: number;
	pending: number;
	ratePct: number;
	taskSharePct: number;
	overallContribPct: number;
	completedSharePct: number;
	rectOverallPct: number;
	partialOverallPct: number;
	rejectedOverallPct: number;
	pendingOverallPct: number;
}

function AssigneeBarTooltip({ active, payload }: CustomTooltipProps) {
	if (!active || !payload || payload.length === 0) return null;
	const d = payload[0]?.payload as AssigneeBarDatum | undefined;
	if (!d) return null;
	return (
		<div className="min-w-[200px] rounded-xl border border-border bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs tabular-nums">
			<p className="font-semibold text-foreground">{d.fullName}</p>
			{d.formTitle && <p className="text-[11px] text-muted">{d.formTitle}</p>}
			<div className="mt-2 space-y-1 border-t border-border pt-1.5">
				<div className="flex justify-between gap-4">
					<span className="text-emerald-600">完全整改</span>
					<span className="font-medium">{d.rectified} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-blue-600">部分整改</span>
					<span className="font-medium">{d.partial} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-rose-600">已退回</span>
					<span className="font-medium">{d.rejected} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-zinc-500">待整改</span>
					<span className="font-medium">{d.pending} 题</span>
				</div>
			</div>
			<div className="mt-1.5 space-y-0.5 border-t border-border pt-1.5 text-[11px]">
				<div className="flex justify-between gap-4">
					<span className="text-muted">个人完成率</span>
					<span className="font-semibold text-foreground">
						{d.rectified}/{d.total} ({formatPercent(d.ratePct)})
					</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-muted">占总进度贡献</span>
					<span className="font-semibold text-emerald-700">
						{formatPercent(d.overallContribPct)}
					</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-muted">任务量 / 已完成占比</span>
					<span className="text-foreground">
						{formatPercent(d.taskSharePct)} / {formatPercent(d.completedSharePct)}
					</span>
				</div>
			</div>
		</div>
	);
}

/**
 * 基于 Recharts 的每日进度与责任人占比可视化面板：
 * 包含每日柱线趋势、整体状态环形图、累计推进面积图、责任人占比环形图与责任人横向堆叠条形图。
 */
export function DailyProgressCharts({
	overall,
	days,
	assigneeSummaries,
	includeFormBreakdown = false,
	onlyActiveDays,
	onToggleOnlyActiveDays,
	activeDayCount,
}: DailyProgressChartsProps) {
	const [chartView, setChartView] = useState<ChartViewKey>("trend");
	const [showCreatedBar, setShowCreatedBar] = useState(false);
	const [shareMetric, setShareMetric] = useState<ShareMetric>("overall");
	const [barMetric, setBarMetric] = useState<BarMetric>("count");
	const [barSort, setBarSort] = useState<BarSort>("contribution");

	const periodCreatedTotal = useMemo(
		() => days.reduce((acc, d) => acc + d.created_count, 0),
		[days],
	);

	const trendData = useMemo(() => {
		const filtered =
			onlyActiveDays && activeDayCount > 0
				? days.filter(
						(d) =>
							d.created_count > 0 ||
							d.partial_count > 0 ||
							d.rectified_count > 0 ||
							d.rejected_count > 0,
					)
				: days;
		return filtered.map((d) => ({
			...d,
			shortDate: d.date.slice(5),
			rateValue: d.completion_rate_pct ?? d.completion_rate,
			remaining:
				d.remaining_count ?? Math.max(0, d.cumulative_total - d.cumulative_rectified),
		}));
	}, [days, onlyActiveDays, activeDayCount]);

	const statusSlices = useMemo(() => {
		const total = overall.total;
		const items = [
			{
				key: "rectified",
				name: "完全整改",
				value: overall.rectified,
				color: STATUS_COLORS.rectified,
			},
			{
				key: "partial",
				name: "部分整改",
				value: overall.partial,
				color: STATUS_COLORS.partial,
			},
			{
				key: "pending",
				name: "待整改",
				value: overall.pending,
				color: STATUS_COLORS.pending,
			},
			{
				key: "rejected",
				name: "已退回",
				value: overall.rejected,
				color: STATUS_COLORS.rejected,
			},
		];
		return items.map((it) => ({
			...it,
			pct: total > 0 ? (it.value * 100) / total : 0,
		}));
	}, [overall]);

	const visibleStatusSlices = useMemo(
		() => statusSlices.filter((s) => s.value > 0),
		[statusSlices],
	);

	const overallRatePct = useMemo(
		() => (overall.total > 0 ? (overall.rectified * 100) / overall.total : 0),
		[overall],
	);

	const shareChartData = useMemo(() => {
		const denom = shareMetric === "completed" ? overall.rectified : overall.total;
		const ranked = assigneeSummaries
			.map((row) => {
				const value = shareMetric === "task" ? row.progress.total : row.progress.rectified;
				const pct = denom > 0 ? (value * 100) / denom : 0;
				return {
					row,
					name: formatAssigneeShortName(row, includeFormBreakdown),
					value,
					pct,
					hint: `个人完成 ${row.progress.rectified}/${row.progress.total}（${formatPercent(row.completion_rate_pct)}）`,
				};
			})
			.filter((x) => x.value > 0)
			.sort((a, b) => b.value - a.value);

		const top = ranked.slice(0, 9).map((it, idx) => ({
			name: it.name,
			value: it.value,
			pct: it.pct,
			color: ASSIGNEE_PALETTE[idx % ASSIGNEE_PALETTE.length] as string,
			hint: it.hint,
		}));

		if (ranked.length > 9) {
			const restVal = ranked.slice(9).reduce((s, x) => s + x.value, 0);
			top.push({
				name: `其他 ${ranked.length - 9} 人`,
				value: restVal,
				pct: denom > 0 ? (restVal * 100) / denom : 0,
				color: ASSIGNEE_PALETTE[9],
				hint: "合并展示剩余成员",
			});
		}

		// 「占总进度」视图附带未完成灰区，直观呈现全盘 100% 中每人的贡献占比
		if (shareMetric === "overall" && overall.total > overall.rectified) {
			const unfinished = overall.total - overall.rectified;
			top.push({
				name: "尚未完全整改",
				value: unfinished,
				pct: (unfinished * 100) / overall.total,
				color: UNFINISHED_SLICE_COLOR,
				hint: `含部分整改 ${overall.partial} · 待整改 ${overall.pending} · 退回 ${overall.rejected}`,
			});
		}

		return {
			slices: top,
			list: ranked.map((it, idx) => ({
				...it,
				color:
					idx < 9
						? (ASSIGNEE_PALETTE[idx % ASSIGNEE_PALETTE.length] as string)
						: ASSIGNEE_PALETTE[9],
			})),
		};
	}, [assigneeSummaries, includeFormBreakdown, overall, shareMetric]);

	const assigneeBarData = useMemo<AssigneeBarDatum[]>(() => {
		const total = overall.total;
		const rows = assigneeSummaries
			.filter((r) => r.progress.total > 0)
			.map((r) => {
				const p = r.progress;
				const fullName = r.assignee_label
					? `${r.assignee_name}（${r.assignee_label}）`
					: r.assignee_name || "未指派";
				const shortName = formatAssigneeShortName(r, includeFormBreakdown);
				const label = shortName.length > 12 ? `${shortName.slice(0, 12)}…` : shortName;
				return {
					label,
					fullName,
					formTitle: includeFormBreakdown ? r.form_title : "",
					total: p.total,
					rectified: p.rectified,
					partial: p.partial,
					rejected: p.rejected,
					pending: p.pending,
					ratePct: r.completion_rate_pct,
					taskSharePct: r.task_share_pct,
					overallContribPct: r.overall_contribution_pct,
					completedSharePct: r.completed_share_pct,
					rectOverallPct:
						total > 0 ? Number(((p.rectified * 100) / total).toFixed(1)) : 0,
					partialOverallPct:
						total > 0 ? Number(((p.partial * 100) / total).toFixed(1)) : 0,
					rejectedOverallPct:
						total > 0 ? Number(((p.rejected * 100) / total).toFixed(1)) : 0,
					pendingOverallPct:
						total > 0 ? Number(((p.pending * 100) / total).toFixed(1)) : 0,
				};
			});

		rows.sort((a, b) => {
			if (barSort === "rate") return b.ratePct - a.ratePct || b.rectified - a.rectified;
			if (barSort === "total") return b.total - a.total || b.rectified - a.rectified;
			if (barSort === "pending")
				return (
					b.pending + b.rejected + b.partial - (a.pending + a.rejected + a.partial) ||
					b.total - a.total
				);
			return b.overallContribPct - a.overallContribPct || b.ratePct - a.ratePct;
		});
		return rows;
	}, [assigneeSummaries, barSort, includeFormBreakdown, overall.total]);

	const barChartHeight = Math.max(220, assigneeBarData.length * 36 + 36);

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Tabs
					selectedKey={chartView}
					onSelectionChange={(k) => setChartView(String(k) as ChartViewKey)}
				>
					<Tabs.ListContainer>
						<Tabs.List aria-label="进度图表切换">
							<Tabs.Tab id="trend">
								每日柱线趋势
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="share">
								每人占比饼图
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="assignee_bar">
								责任人进度对比
								<Tabs.Indicator />
							</Tabs.Tab>
							<Tabs.Tab id="cumulative">
								累计推进折线
								<Tabs.Indicator />
							</Tabs.Tab>
						</Tabs.List>
					</Tabs.ListContainer>
				</Tabs>

				{(chartView === "trend" || chartView === "cumulative") && (
					<div className="flex flex-wrap items-center gap-1.5">
						{days.length > activeDayCount && activeDayCount > 0 && (
							<button
								type="button"
								onClick={onToggleOnlyActiveDays}
								className={cn(
									"rounded-lg border px-2.5 py-1 text-[11px] font-medium transition tabular-nums",
									onlyActiveDays
										? "border-zinc-900 bg-zinc-900 text-white"
										: "border-border bg-white text-zinc-600 hover:bg-surface-secondary",
								)}
							>
								{onlyActiveDays
									? `仅看有动态 (${activeDayCount}/${days.length} 天)`
									: `全部日期 (${days.length} 天)`}
							</button>
						)}
						{chartView === "trend" && periodCreatedTotal > 0 && (
							<button
								type="button"
								onClick={() => setShowCreatedBar((v) => !v)}
								className={cn(
									"rounded-lg border px-2.5 py-1 text-[11px] font-medium transition tabular-nums",
									showCreatedBar
										? "border-zinc-500 bg-zinc-100 text-zinc-900"
										: "border-border bg-white text-zinc-500 hover:bg-surface-secondary hover:text-zinc-900",
								)}
							>
								{showCreatedBar
									? `隐藏新增柱 (${periodCreatedTotal})`
									: `叠加新增柱 (+${periodCreatedTotal})`}
							</button>
						)}
					</div>
				)}
			</div>

			{/* 视图 1：每日趋势柱线组合图 + 整体状态环形饼图 */}
			{chartView === "trend" && (
				<div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_310px]">
					<div className="min-w-0 rounded-xl border border-border bg-white p-3.5">
						<div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
							<div>
								<span className="font-medium text-foreground">
									每日整改动态与累计完成率
								</span>
								{!showCreatedBar && periodCreatedTotal > 0 && (
									<span className="ml-2 text-muted">
										已默认隐藏新增柱以防批量导入压扁刻度
									</span>
								)}
							</div>
							<div className="flex flex-wrap items-center gap-3 text-muted">
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-xs bg-emerald-500" />
									完全整改
								</span>
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-xs bg-blue-500" />
									部分整改
								</span>
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-xs bg-rose-500" />
									退回
								</span>
								{showCreatedBar && (
									<span className="inline-flex items-center gap-1">
										<span className="size-2 rounded-xs bg-zinc-400" />
										新增
									</span>
								)}
								<span className="inline-flex items-center gap-1">
									<span className="h-0.5 w-3 rounded-full bg-teal-700" />
									累计完成率
								</span>
							</div>
						</div>

						<div className="h-64 w-full min-w-0">
							<ResponsiveContainer
								width="100%"
								height="100%"
								minWidth={0}
								initialDimension={INITIAL_CHART_DIM}
							>
								<ComposedChart
									data={trendData}
									margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
								>
									<CartesianGrid
										strokeDasharray="3 3"
										vertical={false}
										stroke="#e4e4e7"
									/>
									<XAxis
										dataKey="shortDate"
										tick={{ fontSize: 11, fill: "#71717a" }}
										tickLine={false}
										axisLine={{ stroke: "#e4e4e7" }}
									/>
									<YAxis
										yAxisId="count"
										allowDecimals={false}
										tick={{ fontSize: 11, fill: "#71717a" }}
										tickLine={false}
										axisLine={false}
									/>
									<YAxis
										yAxisId="rate"
										orientation="right"
										domain={[0, 100]}
										unit="%"
										tick={{ fontSize: 11, fill: "#0f766e" }}
										tickLine={false}
										axisLine={false}
										width={42}
									/>
									<Tooltip content={<TrendTooltip />} />
									<Bar
										yAxisId="count"
										dataKey="rectified_count"
										name="完全整改"
										stackId="work"
										fill={STATUS_COLORS.rectified}
										maxBarSize={28}
										radius={[0, 0, 0, 0]}
									/>
									<Bar
										yAxisId="count"
										dataKey="partial_count"
										name="部分整改"
										stackId="work"
										fill={STATUS_COLORS.partial}
										maxBarSize={28}
									/>
									<Bar
										yAxisId="count"
										dataKey="rejected_count"
										name="退回"
										stackId="work"
										fill={STATUS_COLORS.rejected}
										maxBarSize={28}
										radius={[4, 4, 0, 0]}
									/>
									{showCreatedBar && (
										<Bar
											yAxisId="count"
											dataKey="created_count"
											name="新增"
											fill={STATUS_COLORS.created}
											fillOpacity={0.55}
											maxBarSize={18}
											radius={[4, 4, 0, 0]}
										/>
									)}
									<Line
										yAxisId="rate"
										type="monotone"
										dataKey="rateValue"
										name="累计完成率"
										stroke={STATUS_COLORS.rate}
										strokeWidth={2.2}
										dot={{ r: 3, fill: "#ffffff", strokeWidth: 2 }}
										activeDot={{ r: 5 }}
									/>
								</ComposedChart>
							</ResponsiveContainer>
						</div>
					</div>

					{/* 右侧：整体整改状态环形饼图 */}
					<div className="flex min-w-0 flex-col rounded-xl border border-border bg-white p-3.5">
						<div className="mb-1 flex items-center justify-between text-[11px]">
							<span className="font-medium text-foreground">整体状态分布</span>
							<span className="text-muted tabular-nums">共 {overall.total} 题</span>
						</div>

						{overall.total === 0 ? (
							<div className="flex flex-1 items-center justify-center py-10 text-xs text-muted">
								暂无问题数据
							</div>
						) : (
							<>
								<div className="relative h-44 w-full min-w-0">
									<ResponsiveContainer
										width="100%"
										height="100%"
										minWidth={0}
										initialDimension={{ width: 260, height: 176 }}
									>
										<PieChart>
											<Pie
												data={visibleStatusSlices}
												dataKey="value"
												nameKey="name"
												cx="50%"
												cy="50%"
												innerRadius={48}
												outerRadius={70}
												paddingAngle={
													visibleStatusSlices.length > 1 ? 2 : 0
												}
												strokeWidth={0}
											>
												{visibleStatusSlices.map((s) => (
													<Cell key={s.key} fill={s.color} />
												))}
											</Pie>
											<Tooltip content={<PieSliceTooltip />} />
										</PieChart>
									</ResponsiveContainer>
									<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center tabular-nums">
										<span className="text-lg font-semibold text-foreground">
											{formatPercent(overallRatePct)}
										</span>
										<span className="text-[10px] text-muted">
											{overall.rectified} / {overall.total} 完成
										</span>
									</div>
								</div>

								<div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border pt-2.5 text-[11px] tabular-nums">
									{statusSlices.map((s) => (
										<div
											key={s.key}
											className="flex items-center justify-between gap-1.5"
										>
											<span className="inline-flex items-center gap-1.5 truncate text-muted">
												<span
													className="size-2 shrink-0 rounded-full"
													style={{ backgroundColor: s.color }}
												/>
												{s.name}
											</span>
											<span className="shrink-0 font-medium text-foreground">
												{s.value}
												<span className="ml-1 font-normal text-muted">
													{formatPercent(s.pct)}
												</span>
											</span>
										</div>
									))}
								</div>
							</>
						)}
					</div>
				</div>
			)}

			{/* 视图 2：责任人占比环形饼图 + 占比明细排行 */}
			{chartView === "share" && (
				<div className="rounded-xl border border-border bg-white p-3.5">
					<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div className="space-y-0.5">
							<p className="text-xs font-medium text-foreground">
								{shareMetric === "overall"
									? "每人完成占总进度比例（个人完全整改 ÷ 全部总题数）"
									: shareMetric === "completed"
										? "每人占已完成贡献比例（个人完全整改 ÷ 全部完全整改）"
										: "每人任务量占总题数比例（个人总题数 ÷ 全部总题数）"}
							</p>
							<p className="text-[11px] text-muted">
								{shareMetric === "overall"
									? `全员已完成之和 = 总体完成率 ${formatPercent(overallRatePct)}，灰色扇区为尚未完全整改部分`
									: shareMetric === "completed"
										? `基于当前已完全整改的 ${overall.rectified} 条问题计算`
										: `基于当前全部 ${overall.total} 条问题分配计算`}
							</p>
						</div>

						<div className="inline-flex rounded-lg border border-border bg-surface-secondary p-0.5 text-[11px]">
							{(
								[
									{ id: "overall", label: "占总进度" },
									{ id: "completed", label: "占已完成" },
									{ id: "task", label: "任务量占比" },
								] as const
							).map((opt) => (
								<button
									key={opt.id}
									type="button"
									onClick={() => setShareMetric(opt.id)}
									className={cn(
										"rounded-md px-2.5 py-1 font-medium transition",
										shareMetric === opt.id
											? "bg-white text-zinc-950 shadow-2xs"
											: "text-zinc-500 hover:text-zinc-900",
									)}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>

					{shareChartData.slices.length === 0 ? (
						<div className="py-12 text-center text-xs text-muted">
							当前口径下暂无可展示的占比数据
						</div>
					) : (
						<div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
							<div className="relative h-60 w-full min-w-0">
								<ResponsiveContainer
									width="100%"
									height="100%"
									minWidth={0}
									initialDimension={{ width: 280, height: 240 }}
								>
									<PieChart>
										<Pie
											data={shareChartData.slices}
											dataKey="value"
											nameKey="name"
											cx="50%"
											cy="50%"
											innerRadius={62}
											outerRadius={94}
											paddingAngle={
												shareChartData.slices.length > 1 ? 1.5 : 0
											}
											strokeWidth={0}
										>
											{shareChartData.slices.map((s) => (
												<Cell key={s.name} fill={s.color} />
											))}
										</Pie>
										<Tooltip content={<PieSliceTooltip />} />
									</PieChart>
								</ResponsiveContainer>
								<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center tabular-nums">
									<span className="text-lg font-semibold text-foreground">
										{shareMetric === "overall"
											? formatPercent(overallRatePct)
											: shareMetric === "completed"
												? `${overall.rectified}`
												: `${overall.total}`}
									</span>
									<span className="text-[10px] text-muted">
										{shareMetric === "overall"
											? "总体完成率"
											: shareMetric === "completed"
												? "已完全整改"
												: "总问题数"}
									</span>
								</div>
							</div>

							<div className="max-h-60 space-y-2 overflow-y-auto pr-1">
								{shareChartData.list.map((it) => (
									<div
										key={`${it.row.form_id}-${it.row.assignee_id ?? "unassigned"}`}
										className="space-y-1 rounded-lg border border-border/60 bg-surface-secondary/30 px-3 py-1.5 text-xs"
									>
										<div className="flex items-center justify-between gap-2 tabular-nums">
											<span className="inline-flex min-w-0 items-center gap-2 font-medium text-foreground">
												<span
													className="size-2.5 shrink-0 rounded-full"
													style={{ backgroundColor: it.color }}
												/>
												<span className="truncate">{it.name}</span>
											</span>
											<span className="shrink-0 text-[11px] text-muted">
												{it.value} 题 ·{" "}
												<strong className="font-semibold text-foreground">
													{formatPercent(it.pct)}
												</strong>
												<span className="ml-1.5 text-[10px]">
													(个人{" "}
													{formatPercent(it.row.completion_rate_pct)})
												</span>
											</span>
										</div>
										<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/70">
											<div
												className="h-full rounded-full transition-all"
												style={{
													width: `${Math.min(100, Math.max(it.pct, 1.5))}%`,
													backgroundColor: it.color,
												}}
											/>
										</div>
									</div>
								))}
							</div>
						</div>
					)}
				</div>
			)}

			{/* 视图 3：责任人进度横向堆叠条形图 */}
			{chartView === "assignee_bar" && (
				<div className="rounded-xl border border-border bg-white p-3.5">
					<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2 text-[11px]">
							<span className="font-medium text-foreground">责任人进度对比</span>
							<div className="inline-flex rounded-lg border border-border bg-surface-secondary p-0.5">
								{(
									[
										{ id: "count", label: "按题数" },
										{ id: "overall_pct", label: "按占总进度 %" },
										{ id: "rate_pct", label: "按个人完成率 %" },
									] as const
								).map((m) => (
									<button
										key={m.id}
										type="button"
										onClick={() => setBarMetric(m.id)}
										className={cn(
											"rounded-md px-2 py-0.5 font-medium transition",
											barMetric === m.id
												? "bg-white text-zinc-950 shadow-2xs"
												: "text-zinc-500 hover:text-zinc-900",
										)}
									>
										{m.label}
									</button>
								))}
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-1.5 text-[11px]">
							<span className="text-muted">排序：</span>
							{(
								[
									{ id: "contribution", label: "占总进度" },
									{ id: "rate", label: "个人完成率" },
									{ id: "total", label: "任务量" },
									{ id: "pending", label: "未完成数" },
								] as const
							).map((s) => (
								<button
									key={s.id}
									type="button"
									onClick={() => setBarSort(s.id)}
									className={cn(
										"rounded-md border px-2 py-0.5 transition",
										barSort === s.id
											? "border-zinc-900 bg-zinc-900 font-medium text-white"
											: "border-border bg-white text-zinc-600 hover:bg-surface-secondary",
									)}
								>
									{s.label}
								</button>
							))}
						</div>
					</div>

					{assigneeBarData.length === 0 ? (
						<div className="py-12 text-center text-xs text-muted">
							暂无已分配问题的责任人数据
						</div>
					) : (
						<div className="max-h-[460px] overflow-y-auto pr-1">
							<div
								style={{ height: `${barChartHeight}px` }}
								className="w-full min-w-0"
							>
								<ResponsiveContainer
									width="100%"
									height="100%"
									minWidth={0}
									initialDimension={{ width: 640, height: barChartHeight }}
								>
									<BarChart
										data={assigneeBarData}
										layout="vertical"
										margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
									>
										<CartesianGrid
											strokeDasharray="3 3"
											horizontal={false}
											stroke="#e4e4e7"
										/>
										<XAxis
											type="number"
											allowDecimals={barMetric !== "count"}
											domain={
												barMetric === "rate_pct" ? [0, 100] : [0, "auto"]
											}
											unit={barMetric === "count" ? "" : "%"}
											tick={{ fontSize: 11, fill: "#71717a" }}
											tickLine={false}
											axisLine={{ stroke: "#e4e4e7" }}
										/>
										<YAxis
											type="category"
											dataKey="label"
											width={108}
											tick={{ fontSize: 11, fill: "#27272a" }}
											tickLine={false}
											axisLine={false}
										/>
										<Tooltip content={<AssigneeBarTooltip />} />
										{barMetric === "rate_pct" ? (
											<Bar
												dataKey="ratePct"
												name="个人完成率"
												fill={STATUS_COLORS.rectified}
												barSize={18}
												radius={[0, 4, 4, 0]}
												background={{ fill: "#f4f4f5", radius: 4 }}
											/>
										) : barMetric === "overall_pct" ? (
											<>
												<Bar
													dataKey="rectOverallPct"
													name="完全整改占总%"
													stackId="p"
													fill={STATUS_COLORS.rectified}
													barSize={18}
												/>
												<Bar
													dataKey="partialOverallPct"
													name="部分整改占总%"
													stackId="p"
													fill={STATUS_COLORS.partial}
													barSize={18}
												/>
												<Bar
													dataKey="rejectedOverallPct"
													name="退回占总%"
													stackId="p"
													fill={STATUS_COLORS.rejected}
													barSize={18}
												/>
												<Bar
													dataKey="pendingOverallPct"
													name="待整改占总%"
													stackId="p"
													fill={STATUS_COLORS.pending}
													barSize={18}
													radius={[0, 4, 4, 0]}
												/>
											</>
										) : (
											<>
												<Bar
													dataKey="rectified"
													name="完全整改"
													stackId="c"
													fill={STATUS_COLORS.rectified}
													barSize={18}
												/>
												<Bar
													dataKey="partial"
													name="部分整改"
													stackId="c"
													fill={STATUS_COLORS.partial}
													barSize={18}
												/>
												<Bar
													dataKey="rejected"
													name="已退回"
													stackId="c"
													fill={STATUS_COLORS.rejected}
													barSize={18}
												/>
												<Bar
													dataKey="pending"
													name="待整改"
													stackId="c"
													fill={STATUS_COLORS.pending}
													barSize={18}
													radius={[0, 4, 4, 0]}
												/>
											</>
										)}
									</BarChart>
								</ResponsiveContainer>
							</div>
						</div>
					)}
				</div>
			)}

			{/* 视图 4：累计推进燃起折线面积图 */}
			{chartView === "cumulative" && (
				<div className="rounded-xl border border-border bg-white p-3.5">
					<div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
						<span className="font-medium text-foreground">
							累计问题总数、已完成与剩余待闭环趋势
						</span>
						<div className="flex flex-wrap items-center gap-3 text-muted">
							<span className="inline-flex items-center gap-1">
								<span className="h-0.5 w-3 bg-zinc-500" />
								累计总数
							</span>
							<span className="inline-flex items-center gap-1">
								<span className="size-2 rounded-xs bg-emerald-500" />
								累计完全整改
							</span>
							<span className="inline-flex items-center gap-1">
								<span className="h-0.5 w-3 bg-amber-500" />
								剩余待闭环
							</span>
						</div>
					</div>
					<div className="h-64 w-full min-w-0">
						<ResponsiveContainer
							width="100%"
							height="100%"
							minWidth={0}
							initialDimension={INITIAL_CHART_DIM}
						>
							<AreaChart
								data={trendData}
								margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
							>
								<defs>
									<linearGradient
										id="litegridRectFill"
										x1="0"
										y1="0"
										x2="0"
										y2="1"
									>
										<stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
										<stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
									</linearGradient>
								</defs>
								<CartesianGrid
									strokeDasharray="3 3"
									vertical={false}
									stroke="#e4e4e7"
								/>
								<XAxis
									dataKey="shortDate"
									tick={{ fontSize: 11, fill: "#71717a" }}
									tickLine={false}
									axisLine={{ stroke: "#e4e4e7" }}
								/>
								<YAxis
									allowDecimals={false}
									tick={{ fontSize: 11, fill: "#71717a" }}
									tickLine={false}
									axisLine={false}
								/>
								<Tooltip content={<CumulativeTooltip />} />
								<Area
									type="monotone"
									dataKey="cumulative_total"
									name="累计问题总数"
									stroke="#64748b"
									strokeDasharray="4 4"
									strokeWidth={1.8}
									fill="#f1f5f9"
									fillOpacity={0.45}
								/>
								<Area
									type="monotone"
									dataKey="cumulative_rectified"
									name="累计完全整改"
									stroke={STATUS_COLORS.rectified}
									strokeWidth={2.2}
									fill="url(#litegridRectFill)"
								/>
								<Area
									type="monotone"
									dataKey="remaining"
									name="剩余待闭环"
									stroke={STATUS_COLORS.remaining}
									strokeWidth={1.8}
									fill="none"
								/>
							</AreaChart>
						</ResponsiveContainer>
					</div>
				</div>
			)}
		</div>
	);
}
