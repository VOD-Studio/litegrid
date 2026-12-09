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

/** 与全站整改状态一致的色系；完成率与累计推进使用钴蓝 #1F5BD8 */
const STATUS_COLORS = {
	rectified: "#23855a",
	partial: "#c48a0a",
	rejected: "#c8372d",
	pending: "#dde2e9",
	created: "#8a93a3",
	rate: "#1f5bd8",
} as const;

/** 责任人占比 8 色循环色板（对齐 UED Reports.dc.html） */
const ASSIGNEE_PALETTE = [
	"#1f5bd8",
	"#14a3b8",
	"#7c5cd6",
	"#e0782e",
	"#d6457a",
	"#5c8f2e",
	"#b8860b",
	"#6b7a90",
] as const;

const UNFINISHED_SLICE_COLOR = "#dde2e9";
const CHART_BODY_HEIGHT = 320;
const INITIAL_CHART_DIM = { width: 640, height: CHART_BODY_HEIGHT };
const MAX_VISIBLE_ASSIGNEES = 10;

type ChartViewKey = "trend" | "share" | "assignee_bar" | "cumulative";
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

interface AggregatedPerson {
	key: string;
	name: string;
	label: string;
	total: number;
	rectified: number;
	partial: number;
	rejected: number;
	pending: number;
	ratePct: number;
	overallPct: number;
	completedPct: number;
	taskPct: number;
}

/**
 * 汇总图表使用的按责任人聚合数据：
 * 多表单模式下按姓名+标签合并同一责任人，避免图表里出现重复人名与被截断的表单后缀。
 */
function aggregateAssignees(
	rows: AssigneeReportRowDTO[],
	overall: ProgressDTO,
	mergeAcrossForms: boolean,
): AggregatedPerson[] {
	const map = new Map<
		string,
		{
			key: string;
			name: string;
			label: string;
			total: number;
			rectified: number;
			partial: number;
			rejected: number;
			pending: number;
		}
	>();

	for (const r of rows) {
		if (r.progress.total <= 0) continue;
		const name = r.assignee_name || "未指派";
		const label = r.assignee_label || "";
		const key = mergeAcrossForms
			? r.assignee_id || r.assignee_name
				? `person:${name}\u0000${label}`
				: "person:unassigned"
			: `${r.form_id}:${r.assignee_id ?? "unassigned"}`;
		const existing = map.get(key);
		if (existing) {
			existing.total += r.progress.total;
			existing.rectified += r.progress.rectified;
			existing.partial += r.progress.partial;
			existing.rejected += r.progress.rejected;
			existing.pending += r.progress.pending;
		} else {
			map.set(key, {
				key,
				name,
				label,
				total: r.progress.total,
				rectified: r.progress.rectified,
				partial: r.progress.partial,
				rejected: r.progress.rejected,
				pending: r.progress.pending,
			});
		}
	}

	return Array.from(map.values()).map((it) => ({
		...it,
		ratePct: it.total > 0 ? (it.rectified * 100) / it.total : 0,
		overallPct: overall.total > 0 ? (it.rectified * 100) / overall.total : 0,
		completedPct: overall.rectified > 0 ? (it.rectified * 100) / overall.rectified : 0,
		taskPct: overall.total > 0 ? (it.total * 100) / overall.total : 0,
	}));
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

/**
 * 四类进度可视化画布（对齐 UED Reports.dc.html .pane）：
 * 四种视图固定统一高度 244px、无内部滚动条，切换不产生布局抖动。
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
	const [hoveredCmpKey, setHoveredCmpKey] = useState<string | null>(null);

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

	const people = useMemo(
		() => aggregateAssignees(assigneeSummaries, overall, includeFormBreakdown),
		[assigneeSummaries, overall, includeFormBreakdown],
	);

	const shareChartData = useMemo(() => {
		const denom = shareMetric === "completed" ? overall.rectified : overall.total;
		const ranked = people
			.map((p) => {
				const value = shareMetric === "task" ? p.total : p.rectified;
				const pct = denom > 0 ? (value * 100) / denom : 0;
				return {
					key: p.key,
					name: p.name,
					value,
					pct,
					hint: `个人完成 ${p.rectified}/${p.total}（${formatPercent(p.ratePct)}）`,
				};
			})
			.filter((x) => x.value > 0)
			.sort((a, b) => b.value - a.value);

		const cap =
			ranked.length > MAX_VISIBLE_ASSIGNEES ? MAX_VISIBLE_ASSIGNEES - 1 : ranked.length;
		const visible = ranked.slice(0, cap).map((it, idx) => ({
			...it,
			color: ASSIGNEE_PALETTE[idx % ASSIGNEE_PALETTE.length] as string,
		}));

		if (ranked.length > MAX_VISIBLE_ASSIGNEES) {
			const rest = ranked.slice(cap);
			const restVal = rest.reduce((s, x) => s + x.value, 0);
			visible.push({
				key: "others",
				name: `其余 ${rest.length} 人`,
				value: restVal,
				pct: denom > 0 ? (restVal * 100) / denom : 0,
				color: ASSIGNEE_PALETTE[7],
				hint: "合并展示其余责任人，完整明细见下方表格",
			});
		}

		const slices = [...visible];
		if (shareMetric === "overall" && overall.total > overall.rectified) {
			const unfinished = overall.total - overall.rectified;
			slices.push({
				key: "unfinished",
				name: "尚未完全整改",
				value: unfinished,
				pct: (unfinished * 100) / overall.total,
				color: UNFINISHED_SLICE_COLOR,
				hint: `含部分整改 ${overall.partial} · 待整改 ${overall.pending} · 退回 ${overall.rejected}`,
			});
		}

		const maxPct = Math.max(...visible.map((x) => x.pct), 1);
		return { slices, list: visible, maxPct };
	}, [people, overall, shareMetric]);

	const cmpRows = useMemo(() => {
		const sorted = [...people].sort((a, b) => {
			if (barMetric === "rate_pct") return b.ratePct - a.ratePct || b.rectified - a.rectified;
			if (barMetric === "overall_pct")
				return b.overallPct - a.overallPct || b.ratePct - a.ratePct;
			return b.total - a.total || b.rectified - a.rectified;
		});

		const cap =
			sorted.length > MAX_VISIBLE_ASSIGNEES ? MAX_VISIBLE_ASSIGNEES - 1 : sorted.length;
		const display: AggregatedPerson[] = sorted.slice(0, cap);
		if (sorted.length > MAX_VISIBLE_ASSIGNEES) {
			const rest = sorted.slice(cap);
			const total = rest.reduce((s, x) => s + x.total, 0);
			const rectified = rest.reduce((s, x) => s + x.rectified, 0);
			const partial = rest.reduce((s, x) => s + x.partial, 0);
			const rejected = rest.reduce((s, x) => s + x.rejected, 0);
			const pending = rest.reduce((s, x) => s + x.pending, 0);
			display.push({
				key: "others",
				name: `其余 ${rest.length} 人`,
				label: "",
				total,
				rectified,
				partial,
				rejected,
				pending,
				ratePct: total > 0 ? (rectified * 100) / total : 0,
				overallPct: overall.total > 0 ? (rectified * 100) / overall.total : 0,
				completedPct: overall.rectified > 0 ? (rectified * 100) / overall.rectified : 0,
				taskPct: overall.total > 0 ? (total * 100) / overall.total : 0,
			});
		}

		const maxCount = Math.max(...display.map((r) => r.total), 1);
		const maxOverall = Math.max(...display.map((r) => r.overallPct), 0.1);

		return display.map((p) => {
			const scale =
				barMetric === "count"
					? p.total / maxCount
					: barMetric === "overall_pct"
						? p.overallPct / maxOverall
						: 1;
			const w1 = p.total > 0 ? (p.rectified / p.total) * 100 : 0;
			const w2 = p.total > 0 ? (p.partial / p.total) * 100 : 0;
			const w3 = p.total > 0 ? (p.rejected / p.total) * 100 : 0;
			const w4 = Math.max(0, 100 - w1 - w2 - w3);
			const valueText =
				barMetric === "count"
					? `${p.rectified} / ${p.total}`
					: formatPercent(barMetric === "overall_pct" ? p.overallPct : p.ratePct);
			return {
				...p,
				bw: Math.max(scale * 100, p.total > 0 ? 3 : 0),
				w1,
				w2,
				w3,
				w4,
				valueText,
			};
		});
	}, [people, barMetric, overall.rectified, overall.total]);

	const latestRemaining =
		trendData.length > 0
			? trendData[trendData.length - 1].remaining
			: Math.max(0, overall.total - overall.rectified);

	return (
		<div>
			{/* 顶栏固定 34px 高度：左侧四类图表分段切换，右侧随视图切换图例或口径 */}
			<div className="flex min-h-[34px] flex-wrap items-center justify-between gap-3">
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

			{/* 固定高度 320px 画布：四个视图统一占位，切换无任何高度抖动 */}
			<div className="mt-5 h-[320px] w-full min-w-0">
				{/* 视图 1：每日趋势柱线组合图 */}
				{chartView === "trend" && (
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
				)}

				{/* 视图 2：责任人占比环形图 + 双列条形图例（无滚动条） */}
				{chartView === "share" &&
					(shareChartData.slices.length === 0 ? (
						<div className="flex h-full items-center justify-center text-xs text-muted">
							当前口径下暂无可展示的占比数据
						</div>
					) : (
						<div className="grid h-full grid-cols-1 items-center gap-10 lg:grid-cols-[248px_minmax(0,1fr)] lg:pl-4">
							<div className="relative mx-auto size-[232px] shrink-0">
								<ResponsiveContainer
									width="100%"
									height="100%"
									minWidth={0}
									initialDimension={{ width: 232, height: 232 }}
								>
									<PieChart>
										<Pie
											data={shareChartData.slices}
											dataKey="value"
											nameKey="name"
											cx="50%"
											cy="50%"
											innerRadius={74}
											outerRadius={106}
											paddingAngle={
												shareChartData.slices.length > 1 ? 1.5 : 0
											}
											strokeWidth={0}
										>
											{shareChartData.slices.map((s) => (
												<Cell key={s.key} fill={s.color} />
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

							<div className="grid grid-cols-1 gap-x-10 gap-y-3.5 sm:grid-cols-2">
								{shareChartData.list.map((it) => (
									<div
										key={it.key}
										title={it.hint}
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
												className="h-full rounded-[5px] transition-[width] duration-500 ease-out"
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

				{/* 视图 3：责任人对比横向堆叠条（对齐设计稿 Reports.dc.html，无坐标轴与滚动条） */}
				{chartView === "assignee_bar" &&
					(cmpRows.length === 0 ? (
						<div className="flex h-full items-center justify-center text-xs text-muted">
							暂无已分配问题的责任人数据
						</div>
					) : (
						<div
							className={
								cmpRows.length >= 7
									? "flex h-full flex-col justify-between py-1"
									: "flex h-full flex-col justify-center gap-4"
							}
						>
							{cmpRows.map((r) => {
								const dimmed = hoveredCmpKey !== null && hoveredCmpKey !== r.key;
								const detailHint = `${r.name}${r.label ? `（${r.label}）` : ""}：完全 ${r.rectified} · 部分 ${r.partial} · 退回 ${r.rejected} · 待改 ${r.pending}（个人完成率 ${formatPercent(r.ratePct)} · 占总进度 ${formatPercent(r.overallPct)}）`;
								return (
									<div
										key={r.key}
										title={detailHint}
										onMouseEnter={() => setHoveredCmpKey(r.key)}
										onMouseLeave={() => setHoveredCmpKey(null)}
										className="grid grid-cols-[96px_minmax(0,1fr)_76px] items-center gap-x-4 text-[13.5px] transition-opacity duration-150"
										style={{ opacity: dimmed ? 0.45 : 1 }}
									>
										<span className="truncate text-foreground">{r.name}</span>
										<div className="min-w-0">
											<span
												className="flex h-[18px] overflow-hidden rounded-[5px] transition-[width] duration-500 ease-out"
												style={{ width: `${r.bw}%` }}
											>
												{r.w1 > 0 && (
													<i
														className="block h-full"
														style={{
															width: `${r.w1}%`,
															backgroundColor:
																STATUS_COLORS.rectified,
														}}
													/>
												)}
												{r.w2 > 0 && (
													<i
														className="block h-full"
														style={{
															width: `${r.w2}%`,
															backgroundColor: STATUS_COLORS.partial,
														}}
													/>
												)}
												{r.w3 > 0 && (
													<i
														className="block h-full"
														style={{
															width: `${r.w3}%`,
															backgroundColor: STATUS_COLORS.rejected,
														}}
													/>
												)}
												{r.w4 > 0 && (
													<i
														className="block h-full"
														style={{
															width: `${r.w4}%`,
															backgroundColor: STATUS_COLORS.pending,
														}}
													/>
												)}
											</span>
										</div>
										<span className="num text-right text-foreground">
											{r.valueText}
										</span>
									</div>
								);
							})}
						</div>
					))}

				{/* 视图 4：累计推进面积图 */}
				{chartView === "cumulative" && (
					<div className="relative h-full w-full min-w-0">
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
									<linearGradient id="lgCumRectGrad" x1="0" y1="0" x2="0" y2="1">
										<stop offset="5%" stopColor="#1f5bd8" stopOpacity={0.22} />
										<stop offset="95%" stopColor="#1f5bd8" stopOpacity={0.03} />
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
									fill="#eef1f5"
									fillOpacity={0.9}
									strokeWidth={1.6}
								/>
								<Area
									type="monotone"
									dataKey="cumulative_rectified"
									name="累计完全整改"
									stroke="#1f5bd8"
									fill="url(#lgCumRectGrad)"
									strokeWidth={2.4}
								/>
							</AreaChart>
						</ResponsiveContainer>
						<div className="pointer-events-none absolute top-2 right-3 rounded-lg bg-paper/90 px-2 py-0.5 text-[12.5px] text-ink-2">
							剩余待闭环{" "}
							<b className="num text-base font-semibold text-foreground">
								{latestRemaining}
							</b>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
