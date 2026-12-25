import { useReviewQueue } from "@entities/form/api/review-api";
import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import {
	computeTaskAlert,
	extractISODate,
	getTaskProgressPct,
} from "@entities/project/model/deadline";
import { ReviewInbox } from "@features/admin-review/ui/ReviewInbox";
import {
	useAdminDeleteAnyTask,
	useAdminMembersOverview,
	useAdminRejectAnyTaskProgress,
	useAdminSubmitAnyTaskProgress,
	useAdminUpdateAnyTask,
	useReassignMemberTasks,
} from "@features/projects/api/members-api";
import { useAdminTaskLogs, useProjectRiskOverview } from "@features/projects/api/projects-api";
import { EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { ReassignUserModal } from "@features/projects/ui/ReassignUserModal";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import { cn } from "@shared/lib/cn";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, ArrowRightLeft, ClipboardCheck, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/projects/risk")({
	component: AdminProjectRiskPage,
});

/**
 * 统一待办与风险中心（与「工作总览」全员任务口径完全一致）：
 * - 标签 1「任务风险与驳回」：聚合管理范围内开放工作的超期、红/黄预警与已驳回任务，支持直接填报进度、转派、编辑与删除；
 * - 标签 2「验收整改待复核」：直接复用复核收件箱处理各工作整改表单提交。
 */
function AdminProjectRiskPage() {
	const [tab, setTab] = useState<"tasks" | "rectifications">("tasks");
	const { data: issues = [], isLoading } = useProjectRiskOverview();
	const { data: rectQueue = [] } = useReviewQueue();
	const { data: membersResp } = useAdminMembersOverview();

	const submitProgress = useAdminSubmitAnyTaskProgress();
	const rejectProgress = useAdminRejectAnyTaskProgress();
	const updateTask = useAdminUpdateAnyTask();
	const deleteTask = useAdminDeleteAnyTask();
	const reassignTasks = useReassignMemberTasks();

	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);
	const [reassignTargets, setReassignTargets] = useState<IssueDTO[] | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<IssueDTO | null>(null);

	const members = membersResp?.items ?? [];

	const activeTask = useMemo(
		() => (activeTaskId ? (issues.find((t) => t.id === activeTaskId) ?? null) : null),
		[issues, activeTaskId],
	);

	const { data: activeLogs = [], isLoading: logsLoading } = useAdminTaskLogs(
		activeTask?.form_id ?? "",
		activeTask?.id ?? null,
	);

	const stats = issues.reduce(
		(acc, iss) => {
			const al = computeTaskAlert(iss);
			if (al.level === "overdue") acc.overdue++;
			else if (al.level === "red") acc.red++;
			else if (al.level === "yellow") acc.yellow++;
			if (iss.status === "rejected") acc.rejected++;
			return acc;
		},
		{ overdue: 0, red: 0, yellow: 0, rejected: 0 },
	);

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		const target = deleteTarget;
		try {
			await deleteTask.mutateAsync({ formId: target.form_id, issueId: target.id });
			setDeleteTarget(null);
			if (activeTaskId === target.id) setActiveTaskId(null);
			toast.success(`已删除任务「${getIssueDisplayTitle(target)}」`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除任务失败");
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			<header className="shrink-0 border-b border-border bg-white px-4 py-4 md:px-8 md:py-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
							待办与风险中心
						</h1>
						<p className="mt-1 text-xs text-muted">
							集中处理您管理范围内的任务超期预警、已驳回任务与工作验收整改复核。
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
							任务风险与驳回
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
								已驳回任务
							</div>
							<div className="num mt-1 text-2xl font-bold text-brand">
								{stats.rejected}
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
								管理范围内各工作运行平稳，当前无超期预警或已驳回任务
							</div>
						)}
						{issues.map((iss) => {
							const al = computeTaskAlert(iss);
							const pct = getTaskProgressPct(iss);
							const badgeLabel = iss.status === "rejected" ? "已驳回" : al.label;
							const badgeSevere =
								iss.status === "rejected" ||
								al.level === "overdue" ||
								al.level === "red";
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
											<button
												type="button"
												onClick={() => setActiveTaskId(iss.id)}
												className="mt-0.5 text-left font-semibold text-foreground hover:text-brand"
											>
												{getIssueDisplayTitle(iss)}
											</button>
										</div>
										<span
											className={cn(
												"shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
												badgeSevere
													? "bg-st-rej-soft text-st-rej-fg"
													: al.level === "yellow"
														? "bg-st-part-soft text-st-part-fg"
														: "bg-st-ok-soft text-st-ok-fg",
											)}
										>
											{badgeLabel}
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
										<div className="flex items-center gap-2">
											<button
												type="button"
												onClick={() => setActiveTaskId(iss.id)}
												className="font-semibold whitespace-nowrap text-brand"
											>
												详情
											</button>
											<button
												type="button"
												onClick={() => setReassignTargets([iss])}
												className="font-medium whitespace-nowrap text-muted hover:text-foreground"
											>
												转派
											</button>
											<button
												type="button"
												onClick={() => setDeleteTarget(iss)}
												className="font-medium whitespace-nowrap text-st-rej-fg"
											>
												删除
											</button>
										</div>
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
												管理范围内运行平稳，当前无超期预警或已驳回任务
											</td>
										</tr>
									)}
									{issues.map((iss) => {
										const al = computeTaskAlert(iss);
										const pct = getTaskProgressPct(iss);
										const badgeLabel =
											iss.status === "rejected" ? "已驳回" : al.label;
										const badgeSevere =
											iss.status === "rejected" ||
											al.level === "overdue" ||
											al.level === "red";
										return (
											<tr key={iss.id} className="hover:bg-paper">
												<td className="px-4 py-2.5 font-medium whitespace-nowrap text-ink-2">
													{iss.assignee_user_id ? (
														<Link
															to="/admin/members/$userId"
															params={{
																userId: iss.assignee_user_id,
															}}
															search={{ tab: "tasks" }}
															className="hover:text-brand hover:underline"
														>
															{iss.assignee_name || "未指派"}
														</Link>
													) : (
														<span>{iss.assignee_name || "未指派"}</span>
													)}
													{iss.assignee_label && (
														<span className="ml-1 text-[11px] text-muted">
															（{iss.assignee_label}）
														</span>
													)}
												</td>
												<td className="max-w-[340px] px-3 py-2.5">
													<button
														type="button"
														onClick={() => setActiveTaskId(iss.id)}
														className="block max-w-full truncate text-left font-semibold text-foreground hover:text-brand"
													>
														{getIssueDisplayTitle(iss)}
													</button>
												</td>
												<td className="num px-3 py-2.5 whitespace-nowrap text-muted">
													{extractISODate(iss.due_at) || "—"}
												</td>
												<td className="px-3 py-2.5 whitespace-nowrap">
													<span
														className={cn(
															"rounded-md px-2 py-0.5 font-medium",
															badgeSevere
																? "bg-st-rej-soft text-st-rej-fg"
																: al.level === "yellow"
																	? "bg-st-part-soft text-st-part-fg"
																	: "bg-st-ok-soft text-st-ok-fg",
														)}
													>
														{badgeLabel}
													</span>
												</td>
												<td className="num px-3 py-2.5 font-bold">
													{pct}%
												</td>
												<td className="px-4 py-2.5 text-right whitespace-nowrap">
													<div className="inline-flex items-center gap-1.5">
														<button
															type="button"
															onClick={() => setActiveTaskId(iss.id)}
															className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-brand hover:bg-brand-soft"
														>
															处理
															<ArrowRight className="size-3.5" />
														</button>
														<button
															type="button"
															onClick={() =>
																setReassignTargets([iss])
															}
															className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-muted hover:bg-paper-2 hover:text-foreground"
														>
															<ArrowRightLeft className="size-3" />
															转派
														</button>
														<button
															type="button"
															aria-label="删除任务"
															onClick={() => setDeleteTarget(iss)}
															className="rounded-md p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
														>
															<Trash2 className="size-3.5" />
														</button>
													</div>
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

			{/* 任务详情与进度填报抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="admin"
				uploadUrl={activeTask ? `/api/v1/admin/forms/${activeTask.form_id}/media` : ""}
				logs={activeLogs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onSubmitProgress={async (pct, note, photoIds) => {
					if (!activeTask) return;
					await submitProgress.mutateAsync({
						formId: activeTask.form_id,
						issueId: activeTask.id,
						progress_pct: pct,
						note,
						photo_ids: photoIds,
					});
					toast.success(`已更新进度至 ${pct}%`);
				}}
				onReject={async (t, reason, rollbackPct) => {
					await rejectProgress.mutateAsync({
						formId: t.form_id,
						issueId: t.id,
						reason,
						rollback_pct: rollbackPct,
					});
					toast.success("已驳回该任务进度");
				}}
				onEdit={(t) => setEditingTask(t)}
				onReassign={(t) => setReassignTargets([t])}
				onDelete={(t) => setDeleteTarget(t)}
			/>

			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="admin"
				uploadUrl={editingTask ? `/api/v1/admin/forms/${editingTask.form_id}/media` : ""}
				submitting={updateTask.isPending}
				onSave={async (payload) => {
					if (!editingTask) return;
					await updateTask.mutateAsync({
						formId: editingTask.form_id,
						issueId: editingTask.id,
						title: payload.title,
						description: payload.description,
						photo_ids: payload.photo_ids,
						has_schedule_update: true,
						start_at: payload.start_at,
						due_at: payload.due_at,
						has_alert_update: true,
						warn_days_before: payload.warn_days_before,
						urgent_days_before: payload.urgent_days_before,
					});
					toast.success("任务已更新");
					setEditingTask(null);
				}}
			/>

			<ReassignUserModal
				open={Boolean(reassignTargets && reassignTargets.length > 0)}
				onClose={() => setReassignTargets(null)}
				members={members}
				taskCount={reassignTargets?.length ?? 0}
				taskTitle={
					reassignTargets?.length === 1
						? getIssueDisplayTitle(reassignTargets[0])
						: undefined
				}
				submitting={reassignTasks.isPending}
				onConfirm={async (targetUserId) => {
					if (!reassignTargets?.length) return;
					try {
						const res = await reassignTasks.mutateAsync({
							tasks: reassignTargets.map((t) => ({
								form_id: t.form_id,
								issue_id: t.id,
							})),
							target_user_id: targetUserId,
						});
						toast.success(`已转派 ${res.updated} 条任务`);
						setReassignTargets(null);
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "转派失败");
					}
				}}
			/>

			<ConfirmDialog
				open={Boolean(deleteTarget)}
				onClose={() => setDeleteTarget(null)}
				title="确认删除任务"
				description="删除后该任务及其进度记录将被永久移除，并立即从风险提醒中消失。"
				body={
					deleteTarget
						? `确定永久删除任务「${getIssueDisplayTitle(deleteTarget)}」吗？`
						: undefined
				}
				pending={deleteTask.isPending}
				onConfirm={handleConfirmDelete}
			/>
		</div>
	);
}
