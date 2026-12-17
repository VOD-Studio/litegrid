import { getIssueDisplayTitle } from "@entities/form/model/types";
import {
	computeTaskAlert,
	extractISODate,
	getTaskProgressPct,
} from "@entities/project/model/deadline";
import { useProjectRiskOverview } from "@features/projects/api/projects-api";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

export const Route = createFileRoute("/admin/projects/risk")({
	component: AdminProjectRiskPage,
});

/**
 * 管理员跨项目风险与待复核总览：聚合全部开放项目中已超期、红/黄预警及待复核任务。
 */
function AdminProjectRiskPage() {
	const { data: issues = [], isLoading } = useProjectRiskOverview();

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
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 px-5 pt-6 pb-4 md:px-9">
				<h1 className="font-display text-[26px] font-semibold">跨项目风险与待复核总览</h1>
				<p className="mt-1 text-xs text-muted">
					自动聚合全部开放项目中的已超期、红色预警、黄色预警及成员提交待复核任务，点击即可直达对应项目处理。
				</p>
				<div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
					<div className="rounded-2xl bg-st-rej-soft/70 p-4">
						<div className="text-xs text-st-rej-fg">已超期任务</div>
						<div className="num mt-1 text-2xl font-bold text-[#c8372d]">
							{stats.overdue}
						</div>
					</div>
					<div className="rounded-2xl bg-st-rej-soft/45 p-4">
						<div className="text-xs text-st-rej-fg">红色预警</div>
						<div className="num mt-1 text-2xl font-bold text-[#c8372d]">
							{stats.red}
						</div>
					</div>
					<div className="rounded-2xl bg-st-part-soft/75 p-4">
						<div className="text-xs text-st-part-fg">黄色预警</div>
						<div className="num mt-1 text-2xl font-bold text-st-part-fg">
							{stats.yellow}
						</div>
					</div>
					<div className="rounded-2xl bg-brand-soft/80 p-4">
						<div className="text-xs text-brand-deep">待复核提交</div>
						<div className="num mt-1 text-2xl font-bold text-brand">{stats.review}</div>
					</div>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="px-5 pb-12 md:px-9"
				aria-label="风险任务列表"
			>
				<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
					<div className="overflow-x-auto">
						<table className="w-full border-collapse text-left text-xs">
							<thead>
								<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
									<th className="px-4 py-3 font-semibold">所属项目</th>
									<th className="px-3 py-3 font-semibold">任务名称</th>
									<th className="px-3 py-3 font-semibold">负责人</th>
									<th className="px-3 py-3 font-semibold">截止日期</th>
									<th className="px-3 py-3 font-semibold">当前状态</th>
									<th className="px-3 py-3 font-semibold">进度</th>
									<th className="px-4 py-3 text-right font-semibold">跳转</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-[#eef1f5]">
								{isLoading && (
									<tr>
										<td colSpan={7} className="py-10 text-center text-muted">
											正在扫描跨项目风险…
										</td>
									</tr>
								)}
								{!isLoading && issues.length === 0 && (
									<tr>
										<td colSpan={7} className="py-14 text-center text-muted">
											全部项目运行平稳，当前无超期预警或待复核任务
										</td>
									</tr>
								)}
								{issues.map((iss) => {
									const al = computeTaskAlert(iss);
									const pct = getTaskProgressPct(iss);
									return (
										<tr key={iss.id} className="hover:bg-[#f8fafc]">
											<td className="px-4 py-3 font-medium text-ink-2">
												{iss.form_title || "项目"}
											</td>
											<td className="px-3 py-3 font-semibold text-foreground">
												{getIssueDisplayTitle(iss)}
											</td>
											<td className="px-3 py-3 text-ink-2">
												{iss.assignee_name || "未指派"}
											</td>
											<td className="num px-3 py-3 text-muted">
												{extractISODate(iss.due_at) || "—"}
											</td>
											<td className="px-3 py-3">
												<span
													className={cn(
														"rounded-md px-2 py-0.5 font-medium",
														al.level === "overdue" || al.level === "red"
															? "bg-st-rej-soft text-st-rej-fg"
															: al.level === "yellow"
																? "bg-st-part-soft text-st-part-fg"
																: "bg-st-ok-soft text-st-ok-fg",
													)}
												>
													{al.label}
												</span>
											</td>
											<td className="num px-3 py-3 font-bold">{pct}%</td>
											<td className="px-4 py-3 text-right">
												<Link
													to="/admin/projects/$projectId"
													params={{ projectId: iss.form_id }}
													className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
												>
													处理
													<ArrowRight className="size-3.5" />
												</Link>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</div>
			</ScrollArea>
		</div>
	);
}
