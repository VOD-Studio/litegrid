import { useReviewQueue } from "@entities/form/api/review-api";
import { getIssueDisplayTitle } from "@entities/form/model/types";
import {
	computeTaskAlert,
	extractISODate,
	getTaskProgressPct,
} from "@entities/project/model/deadline";
import { ReviewInbox } from "@features/admin-review/ui/ReviewInbox";
import { useProjectRiskOverview } from "@features/projects/api/projects-api";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, ClipboardCheck } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/admin/projects/risk")({
	component: AdminProjectRiskPage,
});

/**
 * 统一待办与风险中心（合并原「风险与待复核」与「整改待复核」，消除重复侧栏入口）：
 * - 标签 1「工作任务预警与待复核」：聚合管理范围内开放工作的超期、红/黄预警与待复核任务；
 * - 标签 2「验收整改待复核」：直接复用复核收件箱处理各工作整改表单提交。
 */
function AdminProjectRiskPage() {
	const [tab, setTab] = useState<"tasks" | "rectifications">("tasks");
	const { data: issues = [], isLoading } = useProjectRiskOverview();
	const { data: rectQueue = [] } = useReviewQueue();

	const stats = issues.reduce(
		(acc, iss) => {
			const al = computeTaskAlert(iss);
			if (al.level === "overdue") acc.overdue++;
			else if (al.level === "red") acc.red++;
			else if (al.level === "yellow") acc.yellow++;
			if (iss.rectification?.submitted_at && !iss.rectification.reviewed_at) acc.review++;
			return acc;
		},
		{ overdue: 0, red: 0, yellow: 0, review: 0 },
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			<header className="shrink-0 border-b border-border bg-white px-4 py-4 md:px-8 md:py-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
							待办与风险中心
						</h1>
						<p className="mt-1 text-xs text-muted">
							集中处理您管理范围内的任务超期预警、进度待复核与工作验收整改复核。
						</p>
					</div>

					<div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-paper p-1 text-xs">
						<button
							type="button"
							onClick={() => setTab("tasks")}
							className={cn(
								"inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors",
								tab === "tasks"
									? "bg-white font-semibold text-brand shadow-2xs ring-1 ring-border"
									: "text-muted hover:text-foreground",
							)}
						>
							<AlertTriangle className="size-3.5" />
							任务风险与待复核
							<span className="num rounded bg-paper-2 px-1.5 py-0.5 text-[11px]">
								{issues.length}
							</span>
						</button>
						<button
							type="button"
							onClick={() => setTab("rectifications")}
							className={cn(
								"inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors",
								tab === "rectifications"
									? "bg-white font-semibold text-brand shadow-2xs ring-1 ring-border"
									: "text-muted hover:text-foreground",
							)}
						>
							<ClipboardCheck className="size-3.5" />
							验收整改待复核
							<span className="num rounded bg-paper-2 px-1.5 py-0.5 text-[11px]">
								{rectQueue.length}
							</span>
						</button>
					</div>
				</div>

				{tab === "tasks" && (
					<div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
						<div className="rounded-xl border border-rose-200 bg-st-rej-soft/60 p-3">
							<div className="text-[11px] font-medium text-st-rej-fg">已超期任务</div>
							<div className="num mt-1 text-2xl font-bold text-rose-700">
								{stats.overdue}
							</div>
						</div>
						<div className="rounded-xl border border-rose-200/80 bg-st-rej-soft/35 p-3">
							<div className="text-[11px] font-medium text-st-rej-fg">红色预警</div>
							<div className="num mt-1 text-2xl font-bold text-rose-600">
								{stats.red}
							</div>
						</div>
						<div className="rounded-xl border border-amber-200 bg-st-part-soft/75 p-3">
							<div className="text-[11px] font-medium text-st-part-fg">黄色预警</div>
							<div className="num mt-1 text-2xl font-bold text-st-part-fg">
								{stats.yellow}
							</div>
						</div>
						<div className="rounded-xl border border-indigo-200 bg-brand-soft/80 p-3">
							<div className="text-[11px] font-medium text-brand-deep">
								任务待复核
							</div>
							<div className="num mt-1 text-2xl font-bold text-brand">
								{stats.review}
							</div>
						</div>
					</div>
				)}
			</header>

			{tab === "rectifications" ? (
				<div className="flex min-h-0 flex-1 flex-col">
					<ReviewInbox />
				</div>
			) : (
				<ScrollArea
					className="flex-1"
					viewportClassName="px-4 py-4 md:px-8 md:py-5"
					aria-label="风险任务列表"
				>
					{/* 移动端卡片列表 */}
					<div className="space-y-2.5 md:hidden">
						{isLoading && (
							<div className="rounded-xl border border-border bg-white py-10 text-center text-xs text-muted">
								正在扫描工作风险…
							</div>
						)}
						{!isLoading && issues.length === 0 && (
							<div className="rounded-xl border border-border bg-white py-12 text-center text-xs text-muted">
								管理范围内各工作运行平稳，当前无超期预警或待复核任务
							</div>
						)}
						{issues.map((iss) => {
							const al = computeTaskAlert(iss);
							const pct = getTaskProgressPct(iss);
							return (
								<div
									key={iss.id}
									className="space-y-2 rounded-xl border border-border bg-white p-3.5 text-xs"
								>
									<div className="flex items-start justify-between gap-2">
										<div className="min-w-0 flex-1">
											<div className="text-[11px] font-medium text-muted">
												{iss.assignee_name || "未指派"}
												{iss.assignee_label
													? ` · ${iss.assignee_label}`
													: ""}
											</div>
											<div className="mt-0.5 font-semibold text-foreground">
												{getIssueDisplayTitle(iss)}
											</div>
										</div>
										<span
											className={cn(
												"shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
												al.level === "overdue" || al.level === "red"
													? "bg-st-rej-soft text-st-rej-fg"
													: al.level === "yellow"
														? "bg-st-part-soft text-st-part-fg"
														: "bg-st-ok-soft text-st-ok-fg",
											)}
										>
											{al.label}
										</span>
									</div>
									<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
										<span className="text-muted">
											截止{" "}
											<span className="num">
												{extractISODate(iss.due_at) || "—"}
											</span>{" "}
											·{" "}
											<strong className="num text-foreground">{pct}%</strong>
										</span>
										{iss.assignee_user_id ? (
											<Link
												to="/admin/members/$userId"
												params={{ userId: iss.assignee_user_id }}
												search={{ tab: "tasks" }}
												className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-brand"
											>
												去处理
												<ArrowRight className="size-3.5" />
											</Link>
										) : (
											<Link
												to="/admin"
												search={{ tab: "tasks" }}
												className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-brand"
											>
												去处理
												<ArrowRight className="size-3.5" />
											</Link>
										)}
									</div>
								</div>
							);
						})}
					</div>

					{/* 桌面端表格 */}
					<div className="hidden overflow-hidden rounded-xl border border-border bg-white md:block">
						<div className="overflow-x-auto">
							<table className="w-full border-collapse text-left text-xs">
								<thead>
									<tr className="border-b border-border bg-paper text-muted">
										<th className="px-4 py-2.5 font-semibold">负责人</th>
										<th className="px-3 py-2.5 font-semibold">任务名称</th>
										<th className="px-3 py-2.5 font-semibold">截止日期</th>
										<th className="px-3 py-2.5 font-semibold">当前状态</th>
										<th className="px-3 py-2.5 font-semibold">进度</th>
										<th className="px-4 py-2.5 text-right font-semibold">
											操作
										</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{isLoading && (
										<tr>
											<td
												colSpan={6}
												className="py-10 text-center text-muted"
											>
												正在扫描任务风险…
											</td>
										</tr>
									)}
									{!isLoading && issues.length === 0 && (
										<tr>
											<td
												colSpan={6}
												className="py-14 text-center text-muted"
											>
												管理范围内运行平稳，当前无超期预警或待复核任务
											</td>
										</tr>
									)}
									{issues.map((iss) => {
										const al = computeTaskAlert(iss);
										const pct = getTaskProgressPct(iss);
										return (
											<tr key={iss.id} className="hover:bg-paper">
												<td className="px-4 py-2.5 font-medium whitespace-nowrap text-ink-2">
													{iss.assignee_name || "未指派"}
													{iss.assignee_label && (
														<span className="ml-1 text-[11px] text-muted">
															（{iss.assignee_label}）
														</span>
													)}
												</td>
												<td className="px-3 py-2.5 font-semibold text-foreground">
													{getIssueDisplayTitle(iss)}
												</td>
												<td className="num px-3 py-2.5 whitespace-nowrap text-muted">
													{extractISODate(iss.due_at) || "—"}
												</td>
												<td className="px-3 py-2.5 whitespace-nowrap">
													<span
														className={cn(
															"rounded-md px-2 py-0.5 font-medium",
															al.level === "overdue" ||
																al.level === "red"
																? "bg-st-rej-soft text-st-rej-fg"
																: al.level === "yellow"
																	? "bg-st-part-soft text-st-part-fg"
																	: "bg-st-ok-soft text-st-ok-fg",
														)}
													>
														{al.label}
													</span>
												</td>
												<td className="num px-3 py-2.5 font-bold">
													{pct}%
												</td>
												<td className="px-4 py-2.5 text-right whitespace-nowrap">
													{iss.assignee_user_id ? (
														<Link
															to="/admin/members/$userId"
															params={{
																userId: iss.assignee_user_id,
															}}
															search={{ tab: "tasks" }}
															className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
														>
															处理
															<ArrowRight className="size-3.5" />
														</Link>
													) : (
														<Link
															to="/admin"
															search={{ tab: "tasks" }}
															className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
														>
															处理
															<ArrowRight className="size-3.5" />
														</Link>
													)}
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</div>
				</ScrollArea>
			)}
		</div>
	);
}
