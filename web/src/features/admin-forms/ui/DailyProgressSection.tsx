import type { DailyProgressReportDTO } from "@entities/form/model/types";
import { Card, Chip, ProgressBar, Spinner, Tabs } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { offsetLocalISODate } from "@shared/lib/date";
import { CalendarDays, FileSpreadsheet } from "lucide-react";
import { useMemo, useState } from "react";

type RangePresetKey = "today" | "7d" | "14d" | "30d" | "custom";

const PRESETS: Array<{
	key: Exclude<RangePresetKey, "custom">;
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
	/** 是否展示「按表单明细」子表（跨表单全局报表开启，单表单关闭） */
	includeFormBreakdown?: boolean;
	/** 紧凑模式（嵌入表单详情概览页时减少外边距） */
	compact?: boolean;
}

/**
 * 每日工作进度统计区块（单表单概览与跨表单全局报表共用）：
 * 包含快捷日期预设、自定义起止日期、一键导出 Excel（.xlsx）、每日趋势柱图与多维明细表。
 */
export function DailyProgressSection({
	title = "每日完成进度",
	subtitle = "按日统计新增、部分整改、完全整改与退回数量，以及累计完成率",
	from,
	to,
	onRangeChange,
	report,
	isLoading,
	error,
	exportUrl,
	includeFormBreakdown = false,
	compact = false,
}: DailyProgressSectionProps) {
	const [tableTab, setTableTab] = useState<"days" | "by_form" | "by_assignee">("days");

	const activePreset = useMemo<RangePresetKey>(() => {
		const today = offsetLocalISODate(0);
		if (to !== today) return "custom";
		for (const p of PRESETS) {
			if (from === offsetLocalISODate(p.offsetDays)) return p.key;
		}
		return "custom";
	}, [from, to]);

	const days = report?.days ?? [];
	const byForm = report?.by_form ?? [];
	const byAssignee = report?.by_assignee ?? [];

	const periodTotals = useMemo(() => {
		let created = 0;
		let partial = 0;
		let rectified = 0;
		let rejected = 0;
		for (const d of days) {
			created += d.created_count;
			partial += d.partial_count;
			rectified += d.rectified_count;
			rejected += d.rejected_count;
		}
		return { created, partial, rectified, rejected };
	}, [days]);

	const maxBarValue = useMemo(() => {
		let m = 1;
		for (const d of days) {
			const stacked = d.rectified_count + d.partial_count + d.rejected_count;
			if (stacked > m) m = stacked;
			if (d.created_count > m) m = d.created_count;
		}
		return m;
	}, [days]);

	const daysDescending = useMemo(() => [...days].reverse(), [days]);
	const labelStride = days.length > 20 ? 4 : days.length > 12 ? 2 : 1;

	return (
		<Card className={cn("overflow-hidden", compact ? "p-4" : "p-5")}>
			<div className="space-y-4">
				{/* 头部标题 + 日期筛选 + 导出 Excel */}
				<div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
					<div className="space-y-0.5">
						<div className="flex items-center gap-2">
							<CalendarDays className="size-4 text-muted" />
							<h2 className="text-sm font-semibold text-foreground">{title}</h2>
							{report && (
								<Chip size="sm" variant="soft" color="default">
									{report.from} ~ {report.to}
								</Chip>
							)}
						</div>
						<p className="text-xs text-muted">{subtitle}</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<div className="inline-flex rounded-xl border border-border bg-surface-secondary p-0.5">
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
												? "bg-white text-zinc-950 shadow-2xs"
												: "text-zinc-500 hover:text-zinc-900",
										)}
									>
										{p.label}
									</button>
								);
							})}
						</div>

						<div className="flex items-center gap-1.5 rounded-xl border border-border bg-white px-2.5 py-1 text-xs">
							<input
								type="date"
								aria-label="开始日期"
								value={from}
								max={to || undefined}
								onChange={(e) => {
									if (e.target.value) onRangeChange(e.target.value, to);
								}}
								className="bg-transparent text-xs text-foreground outline-none tabular-nums"
							/>
							<span className="text-muted">至</span>
							<input
								type="date"
								aria-label="结束日期"
								value={to}
								min={from || undefined}
								onChange={(e) => {
									if (e.target.value) onRangeChange(from, e.target.value);
								}}
								className="bg-transparent text-xs text-foreground outline-none tabular-nums"
							/>
						</div>

						<a
							href={exportUrl}
							className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800"
						>
							<FileSpreadsheet className="size-3.5" />
							导出每日进度表 (.xlsx)
						</a>
					</div>
				</div>

				{/* 区间汇总指标条 */}
				<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
					<div className="rounded-xl border border-border bg-surface-secondary/50 px-3 py-2.5">
						<p className="text-[11px] text-muted">区间完全整改</p>
						<p className="mt-0.5 text-lg font-semibold text-emerald-600 tabular-nums">
							{periodTotals.rectified}
						</p>
					</div>
					<div className="rounded-xl border border-border bg-surface-secondary/50 px-3 py-2.5">
						<p className="text-[11px] text-muted">区间部分整改</p>
						<p className="mt-0.5 text-lg font-semibold text-accent tabular-nums">
							{periodTotals.partial}
						</p>
					</div>
					<div className="rounded-xl border border-border bg-surface-secondary/50 px-3 py-2.5">
						<p className="text-[11px] text-muted">区间新增问题</p>
						<p className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
							{periodTotals.created}
						</p>
					</div>
					<div className="rounded-xl border border-border bg-surface-secondary/50 px-3 py-2.5">
						<p className="text-[11px] text-muted">区间退回重改</p>
						<p className="mt-0.5 text-lg font-semibold text-danger tabular-nums">
							{periodTotals.rejected}
						</p>
					</div>
				</div>

				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-12 text-xs text-muted">
						<Spinner size="sm" />
						正在统计每日进度…
					</div>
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
						{/* 轻量纯 CSS 每日趋势柱图 */}
						<div className="rounded-xl border border-border bg-surface-secondary/35 p-3.5">
							<div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
								<span className="font-medium text-foreground">每日动态趋势</span>
								<div className="flex flex-wrap items-center gap-3">
									<span className="inline-flex items-center gap-1">
										<span className="size-2 rounded-xs bg-emerald-500" />
										完全整改
									</span>
									<span className="inline-flex items-center gap-1">
										<span className="size-2 rounded-xs bg-blue-500" />
										部分整改
									</span>
									<span className="inline-flex items-center gap-1">
										<span className="size-2 rounded-xs bg-rose-400" />
										退回
									</span>
									<span className="inline-flex items-center gap-1">
										<span className="size-2 rounded-xs bg-zinc-400" />
										新增
									</span>
								</div>
							</div>

							<div className="overflow-x-auto pb-1">
								<div
									className="flex h-36 items-end gap-1.5"
									style={{
										minWidth:
											days.length > 16 ? `${days.length * 28}px` : "100%",
									}}
								>
									{days.map((d, idx) => {
										const rectH = Math.round(
											(d.rectified_count / maxBarValue) * 100,
										);
										const partH = Math.round(
											(d.partial_count / maxBarValue) * 100,
										);
										const rejH = Math.round(
											(d.rejected_count / maxBarValue) * 100,
										);
										const createdH = Math.round(
											(d.created_count / maxBarValue) * 100,
										);
										const showLabel =
											idx === 0 ||
											idx === days.length - 1 ||
											idx % labelStride === 0;
										const shortDate = d.date.slice(5);
										const tip = `${d.date}｜新增 ${d.created_count}，完全整改 ${d.rectified_count}，部分整改 ${d.partial_count}，退回 ${d.rejected_count}｜累计完成 ${d.cumulative_rectified}/${d.cumulative_total}（${d.completion_rate}%）`;
										return (
											<div
												key={d.date}
												title={tip}
												className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
											>
												<div className="flex h-[108px] w-full max-w-8 items-end justify-center gap-0.5 rounded-t-md px-0.5 transition group-hover:bg-zinc-200/50">
													{/* 整改/退回堆叠柱 */}
													<div className="flex h-full w-1/2 flex-col justify-end overflow-hidden rounded-t-xs">
														{d.rejected_count > 0 && (
															<div
																style={{
																	height: `${Math.max(rejH, 6)}%`,
																}}
																className="w-full bg-rose-400"
															/>
														)}
														{d.partial_count > 0 && (
															<div
																style={{
																	height: `${Math.max(partH, 6)}%`,
																}}
																className="w-full bg-blue-500"
															/>
														)}
														{d.rectified_count > 0 && (
															<div
																style={{
																	height: `${Math.max(rectH, 6)}%`,
																}}
																className="w-full bg-emerald-500"
															/>
														)}
														{d.rectified_count +
															d.partial_count +
															d.rejected_count ===
															0 && (
															<div className="h-[2px] w-full bg-zinc-200" />
														)}
													</div>
													{/* 新增问题柱 */}
													<div className="flex h-full w-1/2 flex-col justify-end overflow-hidden rounded-t-xs">
														{d.created_count > 0 ? (
															<div
																style={{
																	height: `${Math.max(createdH, 6)}%`,
																}}
																className="w-full bg-zinc-400/80"
															/>
														) : (
															<div className="h-[2px] w-full bg-zinc-200" />
														)}
													</div>
												</div>
												<span className="h-4 text-[10px] leading-4 text-muted tabular-nums">
													{showLabel ? shortDate : ""}
												</span>
											</div>
										);
									})}
								</div>
							</div>
						</div>

						{/* 明细表维度切换 */}
						<div className="space-y-2.5">
							<Tabs
								selectedKey={tableTab}
								onSelectionChange={(k) =>
									setTableTab(String(k) as "days" | "by_form" | "by_assignee")
								}
							>
								<Tabs.ListContainer>
									<Tabs.List aria-label="每日进度明细维度">
										<Tabs.Tab id="days">
											按日汇总（{days.length} 天）
											<Tabs.Indicator />
										</Tabs.Tab>
										{includeFormBreakdown && (
											<Tabs.Tab id="by_form">
												按表单明细（{byForm.length}）
												<Tabs.Indicator />
											</Tabs.Tab>
										)}
										<Tabs.Tab id="by_assignee">
											按责任人明细（{byAssignee.length}）
											<Tabs.Indicator />
										</Tabs.Tab>
									</Tabs.List>
								</Tabs.ListContainer>

								<Tabs.Panel id="days" className="pt-2.5">
									<div className="max-h-72 overflow-auto rounded-xl border border-border">
										<table className="w-full min-w-[580px] border-collapse text-left text-xs">
											<thead className="sticky top-0 bg-surface-secondary text-[11px] font-medium text-muted">
												<tr className="border-b border-border">
													<th className="px-3.5 py-2.5">日期</th>
													<th className="px-3 py-2.5 text-right">新增</th>
													<th className="px-3 py-2.5 text-right">
														部分整改
													</th>
													<th className="px-3 py-2.5 text-right">
														完全整改
													</th>
													<th className="px-3 py-2.5 text-right">退回</th>
													<th className="px-3 py-2.5 text-right">
														累计完成/总数
													</th>
													<th className="w-36 px-3.5 py-2.5">
														累计完成率
													</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-border tabular-nums">
												{daysDescending.map((row) => (
													<tr
														key={row.date}
														className="hover:bg-surface-secondary/50"
													>
														<td className="px-3.5 py-2 font-medium text-foreground">
															{row.date}
														</td>
														<td className="px-3 py-2 text-right text-muted">
															{row.created_count || "—"}
														</td>
														<td className="px-3 py-2 text-right font-medium text-accent">
															{row.partial_count || "—"}
														</td>
														<td className="px-3 py-2 text-right font-medium text-emerald-600">
															{row.rectified_count || "—"}
														</td>
														<td className="px-3 py-2 text-right text-danger">
															{row.rejected_count || "—"}
														</td>
														<td className="px-3 py-2 text-right text-foreground">
															{row.cumulative_rectified} /{" "}
															{row.cumulative_total}
														</td>
														<td className="px-3.5 py-2">
															<div className="flex items-center gap-2">
																<ProgressBar
																	aria-label={`${row.date} 完成率`}
																	value={row.completion_rate}
																	size="sm"
																	color={
																		row.completion_rate === 100
																			? "success"
																			: "accent"
																	}
																	className="flex-1"
																>
																	<ProgressBar.Track>
																		<ProgressBar.Fill />
																	</ProgressBar.Track>
																</ProgressBar>
																<span className="w-8 text-right text-[11px] text-muted">
																	{row.completion_rate}%
																</span>
															</div>
														</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								</Tabs.Panel>

								{includeFormBreakdown && (
									<Tabs.Panel id="by_form" className="pt-2.5">
										{byForm.length === 0 ? (
											<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
												该日期区间内暂无表单动态记录
											</p>
										) : (
											<div className="max-h-72 overflow-auto rounded-xl border border-border">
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
																key={`${row.date}-${row.form_id}`}
																className="hover:bg-surface-secondary/50"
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
																<td className="px-3 py-2 text-right font-medium text-emerald-600">
																	{row.rectified_count || "—"}
																</td>
																<td className="px-3.5 py-2 text-right text-danger">
																	{row.rejected_count || "—"}
																</td>
															</tr>
														))}
													</tbody>
												</table>
											</div>
										)}
									</Tabs.Panel>
								)}

								<Tabs.Panel id="by_assignee" className="pt-2.5">
									{byAssignee.length === 0 ? (
										<p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted">
											该日期区间内暂无责任人提交记录
										</p>
									) : (
										<div className="max-h-72 overflow-auto rounded-xl border border-border">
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
													{byAssignee.map((row) => (
														<tr
															key={`${row.date}-${row.form_id}-${row.assignee_name}-${row.assignee_label}`}
															className="hover:bg-surface-secondary/50"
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
															<td className="px-3 py-2 text-right font-medium text-emerald-600">
																{row.rectified_count || "—"}
															</td>
															<td className="px-3.5 py-2 text-right text-danger">
																{row.rejected_count || "—"}
															</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
									)}
								</Tabs.Panel>
							</Tabs>
						</div>
					</>
				)}
			</div>
		</Card>
	);
}
