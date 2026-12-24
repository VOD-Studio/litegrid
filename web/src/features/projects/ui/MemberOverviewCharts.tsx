import type { AdminDTO } from "@entities/admin/model/types";
import type {
	DailyProgressReportDTO,
	FormSummaryDTO,
	IssueDTO,
	TaskProgressLogDTO,
} from "@entities/form/model/types";
import { getTaskCompletionState, getTaskProgressPct } from "@entities/project/model/deadline";
import type {
	MemberDailyTrendPointDTO,
	MemberOverviewDTO,
} from "@features/projects/api/members-api";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	BarChart3,
	Calendar,
	CheckCircle2,
	Clock,
	TrendingUp,
	Users,
} from "lucide-react";
import { useMemo } from "react";
import {
	Area,
	AreaChart,
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

const STATUS_COLORS = {
	completed: "#10b981",
	in_progress: "#4f46e5",
	pending: "#94a3b8",
	rejected: "#e11d48",
} as const;

const RANGE_PRESETS = [
	{ key: "today", label: "今日", offset: 0 },
	{ key: "7d", label: "近 7 天", offset: -6 },
	{ key: "14d", label: "近 14 天", offset: -13 },
	{ key: "30d", label: "近 30 天", offset: -29 },
] as const;

function RangePresetBar({
	from,
	to,
	onRangeChange,
	rightSlot,
}: {
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	rightSlot?: React.ReactNode;
}) {
	const today = offsetLocalISODate(0);
	return (
		<div className="flex flex-wrap items-center justify-between gap-2.5">
			<div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-line bg-white p-1">
				{RANGE_PRESETS.map((p) => {
					const targetFrom = offsetLocalISODate(p.offset);
					const active = from === targetFrom && to === today;
					return (
						<button
							key={p.key}
							type="button"
							onClick={() => onRangeChange(targetFrom, today)}
							className={cn(
								"rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
								active
									? "bg-brand text-white shadow-xs"
									: "text-muted hover:bg-paper-2 hover:text-foreground",
							)}
						>
							{p.label}
						</button>
					);
				})}
				<span className="hidden items-center gap-1 px-2 text-[11px] text-muted sm:inline-flex">
					<Calendar className="size-3" />
					<span className="num">
						{from} ~ {to}
					</span>
				</span>
			</div>
			{rightSlot}
		</div>
	);
}

/**
 * 工作总览 · 进度与整改可视化（全员统计图、近期/当日趋势、人员排行下钻、状态分布与最近动态）。
 */
export function GlobalOverviewCharts({
	members,
	tasks,
	rectForms,
	dailyProgress,
	recentLogs,
	from,
	to,
	onRangeChange,
	onSelectMember,
}: {
	members: MemberOverviewDTO[];
	tasks: IssueDTO[];
	rectForms: FormSummaryDTO[];
	dailyProgress?: DailyProgressReportDTO;
	recentLogs: TaskProgressLogDTO[];
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	onSelectMember: (userId: string) => void;
}) {
	const taskById = useMemo(() => {
		const m = new Map<string, IssueDTO>();
		for (const t of tasks) m.set(t.id, t);
		return m;
	}, [tasks]);

	// 1. 近期 / 当日进度趋势数据（融合 daily_progress 与今日完成数）
	const trendData = useMemo(() => {
		const rows = dailyProgress?.days ?? [];
		return rows.map((r) => ({
			date: r.date.slice(5),
			fullDate: r.date,
			推进提交: r.partial_count + r.rectified_count,
			完成达标: r.net_rectified_count,
			新增项: r.created_count,
			驳回: r.rejected_count,
		}));
	}, [dailyProgress]);

	const todaySummary = useMemo(() => {
		const todayISO = offsetLocalISODate(0);
		const row = (dailyProgress?.days ?? []).find((d) => d.date === todayISO);
		return {
			submitted: (row?.partial_count ?? 0) + (row?.rectified_count ?? 0),
			completed: row?.net_rectified_count ?? 0,
			created: row?.created_count ?? 0,
			periodCompleted: dailyProgress?.period_summary.net_rectified_count ?? 0,
		};
	}, [dailyProgress]);

	// 2. 任务状态分布
	const taskStatusData = useMemo(() => {
		const counts = { completed: 0, in_progress: 0, pending: 0, rejected: 0 };
		for (const t of tasks) {
			counts[getTaskCompletionState(t)]++;
		}
		return [
			{
				name: "已完成",
				key: "completed",
				value: counts.completed,
				color: STATUS_COLORS.completed,
			},
			{
				name: "进行中",
				key: "in_progress",
				value: counts.in_progress,
				color: STATUS_COLORS.in_progress,
			},
			{ name: "未开始", key: "pending", value: counts.pending, color: STATUS_COLORS.pending },
			{
				name: "已驳回",
				key: "rejected",
				value: counts.rejected,
				color: STATUS_COLORS.rejected,
			},
		];
	}, [tasks]);

	// 3. 整改表单总体完成情况
	const rectStats = useMemo(() => {
		let total = 0;
		let rectified = 0;
		let partial = 0;
		let pending = 0;
		let rejected = 0;
		let reviewCount = 0;
		for (const f of rectForms) {
			total += f.progress.total;
			rectified += f.progress.rectified;
			partial += f.progress.partial;
			pending += f.progress.pending;
			rejected += f.progress.rejected;
			reviewCount += f.review_count;
		}
		const rate = total > 0 ? Math.round((rectified * 100) / total) : 0;
		return { total, rectified, partial, pending, rejected, reviewCount, rate };
	}, [rectForms]);

	// 4. 人员任务平均进度排行（按任务数 > 0 优先，最多展示前 12 位便于图表清晰）
	const memberRankData = useMemo(() => {
		return [...members]
			.filter((m) => !m.disabled)
			.sort((a, b) => {
				if (b.task_total > 0 !== a.task_total > 0) return b.task_total - a.task_total;
				if (b.average_progress !== a.average_progress)
					return b.average_progress - a.average_progress;
				return b.task_total - a.task_total;
			})
			.slice(0, 12)
			.map((m) => ({
				id: m.id,
				name: m.display_name,
				department: m.department,
				平均进度: m.average_progress,
				任务数: m.task_total,
				风险数: m.task_risk_count,
				整改完成: m.rect_rectified,
				整改总数: m.rect_total,
			}));
	}, [members]);

	return (
		<div className="space-y-4">
			<RangePresetBar
				from={from}
				to={to}
				onRangeChange={onRangeChange}
				rightSlot={
					<Link
						to="/admin/reports"
						className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-3 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand"
					>
						<span>完整 6 维报表与打包导出</span>
						<ArrowUpRight className="size-3.5" />
					</Link>
				}
			/>

			{/* 今日 / 区间快报条 */}
			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				<div className="rounded-xl border border-line bg-white px-4 py-3">
					<div className="text-[11px] font-medium text-muted">今日推进提交</div>
					<div className="num mt-1 text-xl font-bold text-brand">
						{todaySummary.submitted}
					</div>
					<div className="mt-0.5 text-[11px] text-muted">
						今日达标 {todaySummary.completed} 项
					</div>
				</div>
				<div className="rounded-xl border border-line bg-white px-4 py-3">
					<div className="text-[11px] font-medium text-muted">区间净达标</div>
					<div className="num mt-1 text-xl font-bold text-st-ok-fg">
						{todaySummary.periodCompleted}
					</div>
					<div className="mt-0.5 text-[11px] text-muted">
						活跃 {dailyProgress?.period_summary.active_days ?? 0} 天
					</div>
				</div>
				<div className="rounded-xl border border-line bg-white px-4 py-3">
					<div className="text-[11px] font-medium text-muted">整改整体完成率</div>
					<div className="mt-1 flex items-baseline gap-2">
						<span className="num text-xl font-bold text-foreground">
							{rectStats.rate}%
						</span>
						<span className="num text-[11px] text-muted">
							{rectStats.rectified}/{rectStats.total}
						</span>
					</div>
					<div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-mist">
						<div
							className="h-full rounded-full bg-st-ok transition-[width]"
							style={{ width: `${rectStats.rate}%` }}
						/>
					</div>
				</div>
				<div className="rounded-xl border border-line bg-white px-4 py-3">
					<div className="text-[11px] font-medium text-muted">整改待复核 / 驳回</div>
					<div className="mt-1 flex items-baseline gap-2">
						<span
							className={cn(
								"num text-xl font-bold",
								rectStats.reviewCount > 0 ? "text-amber-600" : "text-foreground",
							)}
						>
							{rectStats.reviewCount}
						</span>
						<span className="text-[11px] text-muted">
							驳回 <strong className="num text-st-rej">{rectStats.rejected}</strong>
						</span>
					</div>
					<div className="mt-0.5 text-[11px] text-muted">
						覆盖 {rectForms.length} 张整改表单
					</div>
				</div>
			</div>

			{/* 第一行图表：近期推进趋势 + 任务状态分布 */}
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-8">
					<div className="mb-3 flex items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<TrendingUp className="size-4 text-brand" />
							<h3 className="text-sm font-semibold text-foreground">
								近期 / 当日工作与整改推进趋势
							</h3>
						</div>
						<div className="flex items-center gap-3 text-[11px] text-muted">
							<span className="inline-flex items-center gap-1">
								<span className="size-2 rounded-full bg-indigo-500" />
								推进提交
							</span>
							<span className="inline-flex items-center gap-1">
								<span className="size-2 rounded-full bg-emerald-500" />
								完成达标
							</span>
						</div>
					</div>
					<div className="h-[240px] w-full">
						{trendData.length === 0 ? (
							<div className="flex h-full items-center justify-center text-xs text-muted">
								选定日期区间内暂无推进记录
							</div>
						) : (
							<ResponsiveContainer width="100%" height="100%">
								<AreaChart
									data={trendData}
									margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
								>
									<defs>
										<linearGradient
											id="gradSubmitted"
											x1="0"
											y1="0"
											x2="0"
											y2="1"
										>
											<stop
												offset="5%"
												stopColor="#4f46e5"
												stopOpacity={0.28}
											/>
											<stop
												offset="95%"
												stopColor="#4f46e5"
												stopOpacity={0.02}
											/>
										</linearGradient>
										<linearGradient
											id="gradCompleted"
											x1="0"
											y1="0"
											x2="0"
											y2="1"
										>
											<stop
												offset="5%"
												stopColor="#10b981"
												stopOpacity={0.28}
											/>
											<stop
												offset="95%"
												stopColor="#10b981"
												stopOpacity={0.02}
											/>
										</linearGradient>
									</defs>
									<CartesianGrid
										strokeDasharray="3 3"
										stroke="#e2e8f0"
										vertical={false}
									/>
									<XAxis
										dataKey="date"
										tick={{ fontSize: 11, fill: "#64748b" }}
										axisLine={false}
										tickLine={false}
									/>
									<YAxis
										allowDecimals={false}
										tick={{ fontSize: 11, fill: "#64748b" }}
										axisLine={false}
										tickLine={false}
									/>
									<Tooltip
										contentStyle={{
											borderRadius: 10,
											borderColor: "#e2e8f0",
											fontSize: 12,
										}}
									/>
									<Area
										type="monotone"
										dataKey="推进提交"
										stroke="#4f46e5"
										strokeWidth={2}
										fill="url(#gradSubmitted)"
									/>
									<Area
										type="monotone"
										dataKey="完成达标"
										stroke="#10b981"
										strokeWidth={2}
										fill="url(#gradCompleted)"
									/>
								</AreaChart>
							</ResponsiveContainer>
						)}
					</div>
				</div>

				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-4">
					<div className="mb-2 flex items-center gap-2">
						<CheckCircle2 className="size-4 text-emerald-600" />
						<h3 className="text-sm font-semibold text-foreground">任务状态分布</h3>
					</div>
					{tasks.length === 0 ? (
						<div className="flex h-[240px] items-center justify-center text-xs text-muted">
							暂无任务数据
						</div>
					) : (
						<div className="flex h-[240px] flex-col justify-between">
							<div className="h-[155px] w-full">
								<ResponsiveContainer width="100%" height="100%">
									<PieChart>
										<Pie
											data={taskStatusData.filter((d) => d.value > 0)}
											dataKey="value"
											nameKey="name"
											cx="50%"
											cy="50%"
											innerRadius={44}
											outerRadius={68}
											paddingAngle={2}
										>
											{taskStatusData
												.filter((d) => d.value > 0)
												.map((entry) => (
													<Cell key={entry.key} fill={entry.color} />
												))}
										</Pie>
										<Tooltip
											contentStyle={{
												borderRadius: 10,
												borderColor: "#e2e8f0",
												fontSize: 12,
											}}
										/>
									</PieChart>
								</ResponsiveContainer>
							</div>
							<div className="grid grid-cols-2 gap-1.5 pt-1">
								{taskStatusData.map((d) => (
									<div
										key={d.key}
										className="flex items-center justify-between rounded-lg bg-paper px-2.5 py-1.5 text-xs"
									>
										<span className="flex items-center gap-1.5 text-muted">
											<span
												className="size-2 rounded-full"
												style={{ backgroundColor: d.color }}
											/>
											{d.name}
										</span>
										<span className="num font-semibold text-foreground">
											{d.value}
										</span>
									</div>
								))}
							</div>
						</div>
					)}
				</div>
			</div>

			{/* 第二行：人员进度排行（可点击下钻） + 近期进度动态 */}
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-7">
					<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<BarChart3 className="size-4 text-brand" />
							<h3 className="text-sm font-semibold text-foreground">
								人员工作完成进度排行
							</h3>
						</div>
						<span className="text-[11px] text-muted">点击任意人员直达其专属看板</span>
					</div>
					{memberRankData.length === 0 ? (
						<div className="flex h-[240px] items-center justify-center text-xs text-muted">
							暂无人员数据
						</div>
					) : (
						<div className="space-y-2">
							<div className="h-[210px] w-full">
								<ResponsiveContainer width="100%" height="100%">
									<BarChart
										data={memberRankData}
										layout="vertical"
										margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
									>
										<CartesianGrid
											strokeDasharray="3 3"
											stroke="#eef2f6"
											horizontal={false}
										/>
										<XAxis
											type="number"
											domain={[0, 100]}
											tickFormatter={(v) => `${v}%`}
											tick={{ fontSize: 11, fill: "#64748b" }}
											axisLine={false}
											tickLine={false}
										/>
										<YAxis
											type="category"
											dataKey="name"
											width={72}
											tick={{ fontSize: 12, fill: "#1e293b" }}
											axisLine={false}
											tickLine={false}
										/>
										<Tooltip
											formatter={(value) => [
												`${String(value ?? 0)}%`,
												"平均进度",
											]}
											contentStyle={{
												borderRadius: 10,
												borderColor: "#e2e8f0",
												fontSize: 12,
											}}
										/>
										<Bar
											dataKey="平均进度"
											radius={[0, 6, 6, 0]}
											barSize={16}
											cursor="pointer"
											onClick={(entry) => {
												const id = (entry as unknown as { id?: string })
													?.id;
												if (id) onSelectMember(id);
											}}
										>
											{memberRankData.map((m) => (
												<Cell
													key={m.id}
													fill={
														m.风险数 > 0
															? "#e11d48"
															: m.平均进度 >= 100
																? "#10b981"
																: "#4f46e5"
													}
												/>
											))}
										</Bar>
									</BarChart>
								</ResponsiveContainer>
							</div>

							{/* 快捷人员胶囊下钻条 */}
							<div className="flex flex-wrap gap-1.5 border-t border-line pt-2.5">
								{memberRankData.slice(0, 8).map((m) => (
									<button
										key={m.id}
										type="button"
										onClick={() => onSelectMember(m.id)}
										className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-[11.5px] font-medium text-foreground transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-deep"
									>
										<span>{m.name}</span>
										<span className="num text-[11px] font-semibold text-brand">
											{m.平均进度}%
										</span>
										{m.风险数 > 0 && (
											<span className="num rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-700">
												预警 {m.风险数}
											</span>
										)}
									</button>
								))}
							</div>
						</div>
					)}
				</div>

				{/* 最近推进动态 */}
				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-5">
					<div className="mb-3 flex items-center justify-between">
						<div className="flex items-center gap-2">
							<Clock className="size-4 text-slate-500" />
							<h3 className="text-sm font-semibold text-foreground">
								最新工作进度动态
							</h3>
						</div>
						<span className="num text-[11px] text-muted">{recentLogs.length} 条</span>
					</div>
					{recentLogs.length === 0 ? (
						<div className="flex h-[240px] items-center justify-center text-xs text-muted">
							暂无进度填报记录
						</div>
					) : (
						<div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
							{recentLogs.slice(0, 12).map((log) => {
								const t = taskById.get(log.issue_id);
								return (
									<div
										key={log.id}
										className="rounded-xl border border-line bg-paper/70 px-3 py-2 text-xs"
									>
										<div className="flex items-center justify-between gap-2">
											<span className="truncate font-semibold text-foreground">
												{log.actor_name}
											</span>
											<span className="num shrink-0 rounded bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-brand-deep">
												{log.prev_progress_pct}% → {log.progress_pct}%
											</span>
										</div>
										{t && (
											<div className="mt-0.5 truncate text-[11.5px] font-medium text-slate-700">
												{t.title || t.description}
											</div>
										)}
										{log.note && (
											<p className="mt-1 line-clamp-2 text-[11px] text-muted">
												{log.note}
											</p>
										)}
										<div className="num mt-1 text-[10.5px] text-slate-400">
											{new Date(log.created_at).toLocaleString("zh-CN", {
												month: "2-digit",
												day: "2-digit",
												hour: "2-digit",
												minute: "2-digit",
											})}
										</div>
									</div>
								);
							})}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

/**
 * 人员专属看板 · 「整改进度」标签页（单人推进趋势图、任务/整改占比与详细进度日志）。
 */
export function SingleMemberProgressCharts({
	member,
	tasks,
	trend,
	recentLogs,
	from,
	to,
	onRangeChange,
	onSelectTask,
}: {
	member: MemberOverviewDTO;
	tasks: IssueDTO[];
	trend: MemberDailyTrendPointDTO[];
	recentLogs: TaskProgressLogDTO[];
	from: string;
	to: string;
	onRangeChange: (from: string, to: string) => void;
	onSelectTask?: (task: IssueDTO) => void;
}) {
	const taskById = useMemo(() => {
		const m = new Map<string, IssueDTO>();
		for (const t of tasks) m.set(t.id, t);
		return m;
	}, [tasks]);

	const chartData = useMemo(
		() =>
			trend.map((pt) => ({
				date: pt.date.slice(5),
				任务推进: pt.progress_updates,
				任务达标: pt.tasks_completed,
				整改提交: pt.rect_submitted,
				整改完成: pt.rect_rectified,
			})),
		[trend],
	);

	const taskPie = useMemo(() => {
		const counts = { completed: 0, in_progress: 0, pending: 0, rejected: 0 };
		for (const t of tasks) counts[getTaskCompletionState(t)]++;
		return [
			{ name: "已完成", value: counts.completed, color: STATUS_COLORS.completed },
			{ name: "进行中", value: counts.in_progress, color: STATUS_COLORS.in_progress },
			{ name: "未开始", value: counts.pending, color: STATUS_COLORS.pending },
			{ name: "已驳回", value: counts.rejected, color: STATUS_COLORS.rejected },
		];
	}, [tasks]);

	const rectRate =
		member.rect_total > 0 ? Math.round((member.rect_rectified * 100) / member.rect_total) : 0;

	return (
		<div className="space-y-4">
			<RangePresetBar from={from} to={to} onRangeChange={onRangeChange} />

			<div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-8">
					<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<TrendingUp className="size-4 text-brand" />
							<h3 className="text-sm font-semibold text-foreground">
								{member.display_name} · 近期任务推进与整改趋势
							</h3>
						</div>
						<div className="flex items-center gap-3 text-[11px] text-muted">
							<span className="inline-flex items-center gap-1">
								<span className="size-2 rounded-full bg-indigo-500" />
								任务推进
							</span>
							<span className="inline-flex items-center gap-1">
								<span className="size-2 rounded-full bg-emerald-500" />
								整改完成
							</span>
						</div>
					</div>
					<div className="h-[230px] w-full">
						<ResponsiveContainer width="100%" height="100%">
							<BarChart
								data={chartData}
								margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
							>
								<CartesianGrid
									strokeDasharray="3 3"
									stroke="#e2e8f0"
									vertical={false}
								/>
								<XAxis
									dataKey="date"
									tick={{ fontSize: 11, fill: "#64748b" }}
									axisLine={false}
									tickLine={false}
								/>
								<YAxis
									allowDecimals={false}
									tick={{ fontSize: 11, fill: "#64748b" }}
									axisLine={false}
									tickLine={false}
								/>
								<Tooltip
									contentStyle={{
										borderRadius: 10,
										borderColor: "#e2e8f0",
										fontSize: 12,
									}}
								/>
								<Bar
									dataKey="任务推进"
									fill="#4f46e5"
									radius={[4, 4, 0, 0]}
									maxBarSize={20}
								/>
								<Bar
									dataKey="整改完成"
									fill="#10b981"
									radius={[4, 4, 0, 0]}
									maxBarSize={20}
								/>
							</BarChart>
						</ResponsiveContainer>
					</div>
				</div>

				<div className="rounded-2xl border border-line bg-white p-4 lg:col-span-4">
					<div className="mb-2 flex items-center gap-2">
						<Users className="size-4 text-brand" />
						<h3 className="text-sm font-semibold text-foreground">个人完成占比</h3>
					</div>
					<div className="space-y-3">
						<div className="rounded-xl bg-paper p-3">
							<div className="flex items-center justify-between text-xs">
								<span className="text-muted">工作任务平均进度</span>
								<span className="num font-bold text-brand">
									{member.average_progress}%
								</span>
							</div>
							<div className="mt-1.5 h-2 overflow-hidden rounded-full bg-mist">
								<div
									className="h-full rounded-full bg-brand"
									style={{ width: `${member.average_progress}%` }}
								/>
							</div>
						</div>
						<div className="rounded-xl bg-paper p-3">
							<div className="flex items-center justify-between text-xs">
								<span className="text-muted">整改表单完成率</span>
								<span className="num font-bold text-st-ok-fg">
									{rectRate}%（{member.rect_rectified}/{member.rect_total}）
								</span>
							</div>
							<div className="mt-1.5 h-2 overflow-hidden rounded-full bg-mist">
								<div
									className="h-full rounded-full bg-st-ok"
									style={{ width: `${rectRate}%` }}
								/>
							</div>
						</div>
						<div className="grid grid-cols-2 gap-1.5">
							{taskPie.map((d) => (
								<div
									key={d.name}
									className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5 text-xs"
								>
									<span className="flex items-center gap-1.5 text-muted">
										<span
											className="size-2 rounded-full"
											style={{ backgroundColor: d.color }}
										/>
										{d.name}
									</span>
									<span className="num font-semibold text-foreground">
										{d.value}
									</span>
								</div>
							))}
						</div>
					</div>
				</div>
			</div>

			{/* 进度记录时间线 */}
			<div className="rounded-2xl border border-line bg-white p-4">
				<div className="mb-3 flex items-center justify-between">
					<h3 className="text-sm font-semibold text-foreground">
						历史进度填报与流转记录（{recentLogs.length}）
					</h3>
				</div>
				{recentLogs.length === 0 ? (
					<div className="py-10 text-center text-xs text-muted">暂无进度填报记录</div>
				) : (
					<div className="divide-y divide-line">
						{recentLogs.map((log) => {
							const t = taskById.get(log.issue_id);
							return (
								<div
									key={log.id}
									className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:justify-between"
								>
									<div className="min-w-0 flex-1">
										<div className="flex flex-wrap items-center gap-2">
											<span className="text-xs font-semibold text-foreground">
												{log.actor_name}
											</span>
											<span className="num rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand-deep">
												{log.prev_progress_pct}% → {log.progress_pct}%
											</span>
											{t && (
												<button
													type="button"
													onClick={() => onSelectTask?.(t)}
													className="truncate text-xs font-medium text-brand hover:underline"
												>
													{t.title || t.description}（当前{" "}
													{getTaskProgressPct(t)}%）
												</button>
											)}
										</div>
										{log.note && (
											<p className="mt-1 text-xs text-slate-600">
												{log.note}
											</p>
										)}
										{log.photos.length > 0 && (
											<div className="mt-2 flex flex-wrap gap-1.5">
												{log.photos.map((p) => (
													<img
														key={p.media_id}
														src={p.thumb_url || p.full_url}
														alt="进度照片"
														className="size-12 rounded-lg border border-line object-cover"
													/>
												))}
											</div>
										)}
									</div>
									<span className="num shrink-0 text-[11px] text-muted">
										{new Date(log.created_at).toLocaleString("zh-CN")}
									</span>
								</div>
							);
						})}
					</div>
				)}
			</div>
		</div>
	);
}

export function memberOverviewsToAdminDTOs(members: MemberOverviewDTO[]): AdminDTO[] {
	return members.map((m) => ({
		id: m.id,
		username: m.username,
		display_name: m.display_name,
		department: m.department,
		phone: m.phone,
		has_pin: m.has_pin,
		role: "member",
		disabled: m.disabled,
		created_at: "",
		updated_at: "",
	}));
}
