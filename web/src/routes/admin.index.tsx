import type { FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { useAdminAssignees, useAdminForms } from "@features/admin-forms/api/forms-api";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { Button, SearchField, Spinner } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { formatRelativeTime } from "@shared/lib/date";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Plus, Share2 } from "lucide-react";
import { useMemo, useState } from "react";

interface FormsListSearch {
	status?: FormStatus;
}

export const Route = createFileRoute("/admin/")({
	validateSearch: (search: Record<string, unknown>): FormsListSearch => {
		const raw = search.status;
		if (raw === "open" || raw === "draft" || raw === "closed") {
			return { status: raw };
		}
		return {};
	},
	component: AdminFormsListPage,
});

const STATUS_TABS: Array<{ key: "" | FormStatus; label: string }> = [
	{ key: "", label: "全部" },
	{ key: "open", label: "收集中" },
	{ key: "draft", label: "草稿" },
	{ key: "closed", label: "已关闭" },
];

/** A1 全部表单列表页：贴合设计稿的极简工具风格表格 + 进度条 + 快捷分享/继续设置动作。 */
function AdminFormsListPage() {
	const { status } = Route.useSearch();
	const navigate = useNavigate();
	const [search, setSearch] = useState("");
	const [shareTarget, setShareTarget] = useState<FormSummaryDTO | null>(null);

	const activeStatus: "" | FormStatus = status ?? "";
	const { data: allForms = [], isLoading } = useAdminForms("", "");
	const { data: shareAssignees = [] } = useAdminAssignees(shareTarget?.id ?? "");

	const filteredForms = useMemo(() => {
		const q = search.trim().toLowerCase();
		return allForms.filter((f) => {
			if (activeStatus && f.status !== activeStatus) return false;
			if (
				q &&
				!f.title.toLowerCase().includes(q) &&
				!f.description.toLowerCase().includes(q)
			) {
				return false;
			}
			return true;
		});
	}, [allForms, activeStatus, search]);

	// 顶部待复核快捷入口：找出收到提交最多或有驳回项的收集中表单
	const reviewHighlight = useMemo(() => {
		const openWithSubmissions = allForms.filter(
			(f) => f.status === "open" && f.progress.rectified > 0,
		);
		const totalSubmitted = openWithSubmissions.reduce(
			(acc, item) => acc + item.progress.rectified,
			0,
		);
		return {
			count: totalSubmitted,
			firstFormId: openWithSubmissions[0]?.id ?? null,
		};
	}, [allForms]);

	const handleSelectTab = (next: "" | FormStatus) => {
		void navigate({
			to: "/admin",
			search: next ? { status: next } : {},
		});
	};

	const openFormTarget = (item: FormSummaryDTO) => {
		if (item.status === "draft") {
			void navigate({ to: "/admin/forms/$formId/setup", params: { formId: item.id } });
			return;
		}
		void navigate({ to: "/admin/forms/$formId", params: { formId: item.id } });
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{/* 页头 */}
			<header className="shrink-0 px-5 pt-6 pb-4 md:px-8">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="space-y-1">
						<h1 className="text-xl font-semibold tracking-tight text-zinc-950">
							{activeStatus === "open"
								? "收集中"
								: activeStatus === "draft"
									? "草稿"
									: activeStatus === "closed"
										? "已关闭"
										: "全部表单"}
						</h1>
						<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
							<span>
								一个表单就是一次整改收集：一条链接发给所有责任人，各自打开、各自提交。
							</span>
							{reviewHighlight.count > 0 && reviewHighlight.firstFormId && (
								<Link
									to="/admin/forms/$formId"
									params={{ formId: reviewHighlight.firstFormId }}
									search={{ tab: "submissions" }}
									className="inline-flex items-center gap-0.5 font-medium text-amber-600 hover:text-amber-700"
								>
									{reviewHighlight.count} 条整改待复核
									<ArrowRight className="size-3" />
								</Link>
							)}
						</p>
					</div>

					<Button
						onPress={() => void navigate({ to: "/admin/forms/new" })}
						className="h-9 shrink-0 rounded-xl bg-zinc-900 px-3.5 text-xs font-medium text-white hover:bg-zinc-800"
					>
						<Plus className="size-3.5" />
						新建表单
					</Button>
				</div>

				{/* 筛选与搜索栏 */}
				<div className="mt-5 flex flex-wrap items-center justify-between gap-3">
					<div className="inline-flex items-center gap-1 rounded-xl bg-zinc-100/90 p-1">
						{STATUS_TABS.map((tab) => {
							const active = activeStatus === tab.key;
							return (
								<button
									key={tab.key || "all"}
									type="button"
									onClick={() => handleSelectTab(tab.key)}
									className={cn(
										"rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap transition",
										active
											? "bg-white text-zinc-950 shadow-2xs"
											: "text-zinc-500 hover:text-zinc-900",
									)}
								>
									{tab.label}
								</button>
							);
						})}
					</div>

					<SearchField
						aria-label="搜索表单标题"
						value={search}
						onChange={setSearch}
						className="w-full sm:w-64"
					>
						<SearchField.Group className="h-9 rounded-xl border border-zinc-200 bg-white shadow-none">
							<SearchField.SearchIcon />
							<SearchField.Input placeholder="搜索表单标题…" className="text-xs" />
							<SearchField.ClearButton />
						</SearchField.Group>
					</SearchField>
				</div>
			</header>

			{/* 表单数据表 */}
			<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 md:px-8">
				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-20 text-xs text-zinc-500">
						<Spinner size="sm" />
						加载表单列表中…
					</div>
				) : filteredForms.length === 0 ? (
					<div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-200 py-16 text-center">
						<p className="text-sm font-semibold text-zinc-900">
							{search || activeStatus ? "没有符合条件的表单" : "还没有整改表单"}
						</p>
						<p className="mt-1 text-xs text-zinc-500">
							{search || activeStatus
								? "尝试清空搜索条件或切换状态筛选"
								: "点击「新建表单」，3 步即可导入名单并发出共用填报链接"}
						</p>
						{!search && !activeStatus && (
							<Button
								onPress={() => void navigate({ to: "/admin/forms/new" })}
								className="mt-4 h-9 rounded-xl bg-zinc-900 px-4 text-xs font-medium text-white"
							>
								<Plus className="size-3.5" />
								新建第一个表单
							</Button>
						)}
					</div>
				) : (
					<div className="overflow-x-auto rounded-2xl border border-zinc-200/80">
						<table className="w-full min-w-[640px] border-collapse text-left">
							<thead>
								<tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-[11px] font-medium text-zinc-500">
									<th className="px-4 py-2.5">表单</th>
									<th className="w-24 px-4 py-2.5">状态</th>
									<th className="w-52 px-4 py-2.5">提交进度</th>
									<th className="w-36 px-4 py-2.5">最近提交</th>
									<th className="w-28 px-4 py-2.5 text-right">操作</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-zinc-100 text-xs">
								{filteredForms.map((item) => {
									const pct =
										item.assignee_count > 0
											? Math.min(
													100,
													Math.round(
														(item.submitted_assignee_count /
															item.assignee_count) *
															100,
													),
												)
											: 0;
									return (
										<tr
											key={item.id}
											onClick={() => openFormTarget(item)}
											className="group cursor-pointer transition hover:bg-zinc-50/80"
										>
											<td className="px-4 py-3.5">
												<div className="min-w-0">
													<p className="truncate text-sm font-medium text-zinc-950 group-hover:text-zinc-700">
														{item.title}
													</p>
													<p className="mt-0.5 truncate text-[11px] text-zinc-400">
														{item.description ||
															(item.collection_mode === "self_report"
																? "所有人填同一份表单"
																: "先指派问题模式")}
														{item.progress.rejected > 0 && (
															<span className="ml-2 font-medium text-rose-500">
																· {item.progress.rejected} 条被驳回
															</span>
														)}
													</p>
												</div>
											</td>

											<td className="px-4 py-3.5">
												<FormStatusBadge status={item.status} />
											</td>

											<td className="px-4 py-3.5">
												{item.status === "draft" ? (
													<span className="text-zinc-400">
														{item.assignee_count > 0
															? `已导入 ${item.assignee_count} 位责任人`
															: "尚未发布"}
													</span>
												) : (
													<div className="space-y-1.5">
														<div className="flex items-center justify-between text-[11px]">
															<span className="font-medium text-zinc-700 tabular-nums">
																{item.submitted_assignee_count} /{" "}
																{item.assignee_count} 人已提交
															</span>
															<span className="text-zinc-400 tabular-nums">
																{item.progress.rectified +
																	item.progress.rejected}{" "}
																条
															</span>
														</div>
														<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
															<div
																className="h-full rounded-full bg-zinc-900 transition-all"
																style={{ width: `${pct}%` }}
															/>
														</div>
													</div>
												)}
											</td>

											<td className="px-4 py-3.5 text-zinc-500 tabular-nums">
												{formatRelativeTime(item.latest_submitted_at)}
											</td>

											<td
												className="px-4 py-3.5 text-right"
												onClick={(e) => e.stopPropagation()}
											>
												{item.status === "open" ? (
													<Button
														size="sm"
														variant="secondary"
														onPress={() => setShareTarget(item)}
														className="h-7 rounded-lg px-2.5 text-xs"
													>
														<Share2 className="size-3" />
														分享
													</Button>
												) : item.status === "draft" ? (
													<Button
														size="sm"
														variant="secondary"
														onPress={() =>
															void navigate({
																to: "/admin/forms/$formId/setup",
																params: { formId: item.id },
															})
														}
														className="h-7 rounded-lg px-2.5 text-xs"
													>
														继续设置
													</Button>
												) : (
													<Button
														size="sm"
														variant="ghost"
														onPress={() =>
															void navigate({
																to: "/admin/forms/$formId",
																params: { formId: item.id },
															})
														}
														className="h-7 rounded-lg px-2.5 text-xs text-zinc-600"
													>
														查看
													</Button>
												)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}
			</div>

			{shareTarget && (
				<ShareLinkDialog
					open={Boolean(shareTarget)}
					onClose={() => setShareTarget(null)}
					form={shareTarget}
					assignees={shareAssignees}
				/>
			)}
		</div>
	);
}
