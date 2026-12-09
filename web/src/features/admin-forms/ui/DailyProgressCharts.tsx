import type {
	AssigneeReportRowDTO,
	DailyProgressRowDTO,
	ProgressDTO,
} from "@entities/form/model/types";
import { Label, Switch } from "@heroui/react";
import { formatPercent } from "@shared/lib/format";
import { Segmented } from "@shared/ui/Segmented";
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

/** 与全站整改状态一致的暖色体系；完成率折线用 Clay，剩余待闭环用暖灰 */
const STATUS_COLORS = {
	rectified: "#23855a",
	partial: "#c48a0a",
	rejected: "#c8372d",
	pending: "#dde2e9",
	created: "#8a93a3",
	rate: "#1f5bd8",
	remaining: "#5b6577",
} as const;

/** 责任人系列色：Anthropic 辅助色板（适用于数据可视化） */
const ASSIGNEE_PALETTE = [
	"#1f5bd8",
	"#5c8f2e",
	"#14a3b8",
	"#d6457a",
	"#c48a0a",
	"#14a3b8",
	"#7c5cd6",
	"#7c5cd6",
	"#c9d8f5",
	"#6b7a90",
] as const;

const UNFINISHED_SLICE_COLOR = "#dde2e9";
const INITIAL_CHART_DIM = { width: 640, height: 260 };

type ChartViewKey = "trend" | "cumulative" | "share" | "assignee_bar";
type ShareMetric = "overall" | "completed" | "task";
type BarMetric = "count" | "overall_pct" | "rate_pct";

export interface DailyProgressChartsProps {
	overall: ProgressDTO;
	days: DailyProgressRowDTO[];
	assigneeSummaries: AssigneeReportRowDTO[];
	includeFormBreakdown?: boolean;
	onlyActiveDays: boolean;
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
		<div className="min-w-[184px] rounded-xl bg-white/95 p-3 text-xs shadow-[var(--shadow-soft)] backdrop-blur-xs">
			<p className="mb-2 border-b border-border pb-1.5 font-semibold text-foreground tabular-nums">
				{raw.date}
			</p>
			<div className="space-y-1 tabular-nums">
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-st-ok" />
						完全整改
					</span>
					<span className="font-medium text-st-ok-fg">{raw.rectified_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-st-part" />
						部分整改
					</span>
					<span className="font-medium text-st-part-fg">{raw.partial_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-st-rej" />
						退回重改
					</span>
					<span className="font-medium text-st-rej-fg">{raw.rejected_count}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="inline-flex items-center gap-1.5 text-muted">
						<span className="size-2 rounded-xs bg-st-pend" />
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
						<span className="font-semibold text-brand">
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
		<div className="min-w-[180px] rounded-xl bg-white/95 p-3 text-xs shadow-[var(--shadow-soft)] backdrop-blur-xs">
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
					<span className="font-medium text-st-ok-fg">{raw.cumulative_rectified}</span>
				</div>
				<div className="flex items-center justify-between gap-4">
					<span className="text-muted">剩余待闭环</span>
					<span className="font-medium text-st-part-fg">{remaining}</span>
				</div>
				<div className="flex items-center justify-between gap-4 border-t border-border pt-1.5">
					<span className="text-muted">当日净达标 / 完成率</span>
					<span className="font-semibold text-brand">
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
		<div className="rounded-xl bg-white/95 px-3 py-2 text-xs shadow-[var(--shadow-soft)] backdrop-blur-xs tabular-nums">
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
		<div className="min-w-[200px] rounded-xl bg-white/95 p-3 text-xs shadow-[var(--shadow-soft)] backdrop-blur-xs tabular-nums">
			<p className="font-semibold text-foreground">{d.fullName}</p>
			{d.formTitle && <p className="text-[11px] text-muted">{d.formTitle}</p>}
			<div className="mt-2 space-y-1 border-t border-border pt-1.5">
				<div className="flex justify-between gap-4">
					<span className="text-st-ok-fg">完全整改</span>
					<span className="font-medium">{d.rectified} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-st-part-fg">部分整改</span>
					<span className="font-medium">{d.partial} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-st-rej-fg">已退回</span>
					<span className="font-medium">{d.rejected} 题</span>
				</div>
				<div className="flex justify-between gap-4">
					<span className="text-muted">待整改</span>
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
					<span className="font-semibold text-st-ok-fg">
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
 * 基于 Recharts 的四类进度可视化面板（对齐设计稿 .pane）：
 * 每日趋势柱线图、责任人占比环形图、责任人横向堆叠对比图与累计推进面积图。
 */
export function DailyProgressCharts({
	overall,
	days,
	assigneeSummaries,
	includeFormBreakdown = false,
	onlyActiveDays,
	activeDayCount,
}: DailyProgressChartsProps) {
	const [chartView, setChartView] = useState<ChartViewKey>("trend");
	const [showCreatedBar, setShowCreatedBar] = useState(false);
	const [shareMetric, setShareMetric] = useState<ShareMetric>("overall");
	const [barMetric, setBarMetric] = useState<BarMetric>("count");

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

		const maxPct = Math.max(...ranked.map((x) => x.pct), 1);
		return {
			slices: top,
			maxPct,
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
			if (barMetric === "rate_pct") return b.ratePct - a.ratePct || b.rectified - a.rectified;
			if (barMetric === "overall_pct")
				return b.overallContribPct - a.overallContribPct || b.ratePct - a.ratePct;
			return b.total - a.total || b.rectified - a.rectified;
		});
		return rows;
	}, [assigneeSummaries, barMetric, includeFormBreakdown, overall.total]);

	const barChartHeight = Math.max(220, assigneeBarData.length * 36 + 36);
	const latestRemaining =
		trendData.length > 0
			? trendData[trendData.length - 1].remaining
			: Math.max(0, overall.total - overall.rectified);

	return (
		<div className="space-y-4">
			{/* 顶栏：左侧四类图表分段切换，右侧随视图切换图例或口径 */}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Segmented
					ariaLabel="图表"
					size="sm"
					value={chartView}
					onChange={setChartView}
					options={[
						{ value: "trend", label: "每日趋势" },
						{ value: "share", label: "责任人占比" },
						{ value: "assignee_bar", label: "责任人对比" },
						{ value: "cumulative", label: "累计推进" },
					]}
				/>

				{chartView === "trend" && (
					<div className="flex flex-wrap items-center gap-3.5 text-[12.5px] text-ink-2">
						<span className="inline-flex items-center gap-1.5">
							<span className="size-[9px] rounded-[3px] bg-st-ok" />
							完全整改
						</span>
						<span className="inline-flex items-center gap-1.5">
							<span className="size-[9px] rounded-[3px] bg-st-part" />
							部分整改
						</span>
						<span className="inline-flex items-center gap-1.5">
							<span className="size-[9px] rounded-[3px] bg-st-rej" />
							退回
						</span>
						<span className="inline-flex items-center gap-1.5">
							<span className="h-[2px] w-3.5 rounded-xs bg-brand" />
							累计完成率
						</span>
						<span aria-hidden="true" className="h-4 w-px bg-mist-2" />
						<Switch size="sm" isSelected={showCreatedBar} onChange={setShowCreatedBar}>
							<Switch.Content className="flex items-center gap-2">
								<Label className="cursor-pointer text-[12.5px] font-normal text-muted">
									显示新增
								</Label>
								<Switch.Control>
									<Switch.Thumb />
								</Switch.Control>
							</Switch.Content>
						</Switch>
					</div>
				)}

				{chartView === "share" && (
					<Segmented
						ariaLabel="占比口径"
						size="sm"
						value={shareMetric}
						onChange={setShareMetric}
						options={[
							{ value: "overall", label: "占总进度" },
							{ value: "completed", label: "占已完成" },
							{ value: "task", label: "任务量占比" },
						]}
					/>
				)}

				{chartView === "assignee_bar" && (
					<Segmented
						ariaLabel="对比口径"
						size="sm"
						value={barMetric}
						onChange={setBarMetric}
						options={[
							{ value: "count", label: "按题数" },
							{ value: "overall_pct", label: "按占总进度" },
							{ value: "rate_pct", label: "按个人完成率" },
						]}
					/>
				)}

				{chartView === "cumulative" && (
					<div className="flex flex-wrap items-center gap-3.5 text-[12.5px] text-ink-2">
						<span className="inline-flex items-center gap-1.5">
							<span className="size-[9px] rounded-[3px] bg-mist-2" />
							累计问题
						</span>
						<span className="inline-flex items-center gap-1.5">
							<span className="size-[9px] rounded-[3px] bg-brand" />
							累计完全整改
						</span>
						<span className="text-muted">差值即剩余待闭环</span>
					</div>
				)}
			</div>

			{/* 视图 1：每日趋势柱线组合图 */}
			{chartView === "trend" && (
				<div className="h-60 w-full min-w-0">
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
								stroke="#dde2e9"
							/>
							<XAxis
								dataKey="shortDate"
								tick={{ fontSize: 11, fill: "#5b6577" }}
								tickLine={false}
								axisLine={{ stroke: "#dde2e9" }}
							/>
							<YAxis
								yAxisId="count"
								allowDecimals={false}
								tick={{ fontSize: 11, fill: "#5b6577" }}
								tickLine={false}
								axisLine={false}
							/>
							<YAxis
								yAxisId="rate"
								orientation="right"
								domain={[0, 100]}
								unit="%"
								tick={{ fontSize: 11, fill: "#1f5bd8" }}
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
								maxBarSize={26}
								radius={[0, 0, 0, 0]}
							/>
							<Bar
								yAxisId="count"
								dataKey="partial_count"
								name="部分整改"
								stackId="work"
								fill={STATUS_COLORS.partial}
								maxBarSize={26}
							/>
							<Bar
								yAxisId="count"
								dataKey="rejected_count"
								name="退回"
								stackId="work"
								fill={STATUS_COLORS.rejected}
								maxBarSize={26}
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
			)}

			{/* 视图 2：责任人占比环形图 + 双列条形图例 */}
			{chartView === "share" &&
				(shareChartData.slices.length === 0 ? (
					<div className="py-16 text-center text-xs text-muted">
						当前口径下暂无可展示的占比数据
					</div>
				) : (
					<div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:pl-4">
						<div className="relative mx-auto size-[200px] shrink-0">
							<ResponsiveContainer
								width="100%"
								height="100%"
								minWidth={0}
								initialDimension={{ width: 200, height: 200 }}
							>
								<PieChart>
									<Pie
										data={shareChartData.slices}
										dataKey="value"
										nameKey="name"
										cx="50%"
										cy="50%"
										innerRadius={64}
										outerRadius={90}
										paddingAngle={shareChartData.slices.length > 1 ? 1.5 : 0}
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
								<span className="num text-2xl font-semibold text-foreground">
									{shareMetric === "overall"
										? formatPercent(overallRatePct)
										: shareMetric === "completed"
											? `${overall.rectified}`
											: `${overall.total}`}
								</span>
								<span className="mt-0.5 text-xs text-muted">
									{shareMetric === "overall"
										? "整体完成率"
										: shareMetric === "completed"
											? "已完成题"
											: "全部题"}
								</span>
							</div>
						</div>

						<div className="grid max-h-[210px] grid-cols-1 gap-x-10 gap-y-3 overflow-y-auto pr-1 sm:grid-cols-2">
							{shareChartData.list.map((it) => (
								<div
									key={`${it.row.form_id}-${it.row.assignee_id ?? "unassigned"}`}
									className="flex items-center gap-2.5 text-[13.5px]"
								>
									<span
										className="size-2.5 shrink-0 rounded-[3px]"
										style={{ backgroundColor: it.color }}
									/>
									<span className="w-20 shrink-0 truncate text-foreground">
										{it.name}
									</span>
									<span className="flex h-2.5 flex-1 overflow-hidden rounded-[5px] bg-mist">
										<span
											className="h-full rounded-[5px] transition-[width] duration-500"
											style={{
												width: `${Math.max(4, (it.pct / shareChartData.maxPct) * 100)}%`,
												backgroundColor: it.color,
											}}
										/>
									</span>
									<span className="num w-14 shrink-0 text-right text-foreground">
										{formatPercent(it.pct)}
									</span>
								</div>
							))}
						</div>
					</div>
				))}

			{/* 视图 3：责任人对比横向堆叠条形图 */}
			{chartView === "assignee_bar" &&
				(assigneeBarData.length === 0 ? (
					<div className="py-16 text-center text-xs text-muted">
						暂无已分配问题的责任人数据
					</div>
				) : (
					<div className="max-h-[420px] overflow-y-auto pr-1">
						<div style={{ height: `${barChartHeight}px` }} className="w-full min-w-0">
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
										stroke="#dde2e9"
									/>
									<XAxis
										type="number"
										allowDecimals={barMetric !== "count"}
										domain={barMetric === "rate_pct" ? [0, 100] : [0, "auto"]}
										unit={barMetric === "count" ? "" : "%"}
										tick={{ fontSize: 11, fill: "#5b6577" }}
										tickLine={false}
										axisLine={{ stroke: "#dde2e9" }}
									/>
									<YAxis
										type="category"
										dataKey="label"
										width={108}
										tick={{ fontSize: 12, fill: "#0f1b2d" }}
										tickLine={false}
										axisLine={false}
									/>
									<Tooltip content={<AssigneeBarTooltip />} />
									{barMetric === "rate_pct" ? (
										<Bar
											dataKey="ratePct"
											name="个人完成率"
											fill={STATUS_COLORS.rectified}
											barSize={16}
											radius={[0, 4, 4, 0]}
											background={{ fill: "#dde2e9", radius: 4 }}
										/>
									) : barMetric === "overall_pct" ? (
										<>
											<Bar
												dataKey="rectOverallPct"
												name="完全整改占总%"
												stackId="p"
												fill={STATUS_COLORS.rectified}
												barSize={16}
											/>
											<Bar
												dataKey="partialOverallPct"
												name="部分整改占总%"
												stackId="p"
												fill={STATUS_COLORS.partial}
												barSize={16}
											/>
											<Bar
												dataKey="rejectedOverallPct"
												name="退回占总%"
												stackId="p"
												fill={STATUS_COLORS.rejected}
												barSize={16}
											/>
											<Bar
												dataKey="pendingOverallPct"
												name="待整改占总%"
												stackId="p"
												fill={STATUS_COLORS.pending}
												barSize={16}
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
												barSize={16}
											/>
											<Bar
												dataKey="partial"
												name="部分整改"
												stackId="c"
												fill={STATUS_COLORS.partial}
												barSize={16}
											/>
											<Bar
												dataKey="rejected"
												name="已退回"
												stackId="c"
												fill={STATUS_COLORS.rejected}
												barSize={16}
											/>
											<Bar
												dataKey="pending"
												name="待整改"
												stackId="c"
												fill={STATUS_COLORS.pending}
												barSize={16}
												radius={[0, 4, 4, 0]}
											/>
										</>
									)}
								</BarChart>
							</ResponsiveContainer>
						</div>
					</div>
				))}

			{/* 视图 4：累计推进面积图 */}
			{chartView === "cumulative" && (
				<div className="relative h-60 w-full min-w-0">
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
								<linearGradient id="litegridRectFill" x1="0" y1="0" x2="0" y2="1">
									<stop offset="5%" stopColor="#1f5bd8" stopOpacity={0.22} />
									<stop offset="95%" stopColor="#1f5bd8" stopOpacity={0.02} />
								</linearGradient>
							</defs>
							<CartesianGrid
								strokeDasharray="3 3"
								vertical={false}
								stroke="#dde2e9"
							/>
							<XAxis
								dataKey="shortDate"
								tick={{ fontSize: 11, fill: "#5b6577" }}
								tickLine={false}
								axisLine={{ stroke: "#dde2e9" }}
							/>
							<YAxis
								allowDecimals={false}
								tick={{ fontSize: 11, fill: "#5b6577" }}
								tickLine={false}
								axisLine={false}
							/>
							<Tooltip content={<CumulativeTooltip />} />
							<Area
								type="monotone"
								dataKey="cumulative_total"
								name="累计问题总数"
								stroke="#b8c0cc"
								strokeWidth={1.6}
								fill="#eef1f5"
								fillOpacity={0.85}
							/>
							<Area
								type="monotone"
								dataKey="cumulative_rectified"
								name="累计完全整改"
								stroke="#1f5bd8"
								strokeWidth={2.4}
								fill="url(#litegridRectFill)"
							/>
						</AreaChart>
					</ResponsiveContainer>
					<div className="pointer-events-none absolute top-2 right-3 rounded-lg bg-paper/90 px-2 py-0.5 text-[12.5px] text-ink-2">
						剩余待闭环 <b className="num text-base font-semibold">{latestRemaining}</b>
					</div>
				</div>
			)}
		</div>
	);
}
