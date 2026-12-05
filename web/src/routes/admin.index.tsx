import type { FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { useAdminAssignees, useAdminForms } from "@features/admin-forms/api/forms-api";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { Button, Card, ProgressBar, SearchField, Spinner, Tabs } from "@heroui/react";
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

/** A1 全部表单列表页（纯 HeroUI v3：Tabs + SearchField + Card + ProgressBar + Button）。 */
function AdminFormsListPage() {
	const { status } = Route.useSearch();
	const navigate = useNavigate();
	const [search, setSearch] = useState("");
	const [shareTarget, setShareTarget] = useState<FormSummaryDTO | null>(null);

	const activeStatus: "all" | FormStatus = status ?? "all";
	const { data: allForms = [], isLoading } = useAdminForms("", "");
	const { data: shareAssignees = [] } = useAdminAssignees(shareTarget?.id ?? "");

	const filteredForms = useMemo(() => {
		const q = search.trim().toLowerCase();
		return allForms.filter((f) => {
			if (activeStatus !== "all" && f.status !== activeStatus) return false;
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

	const handleSelectTab = (next: string) => {
		void navigate({
			to: "/admin",
			search: next === "all" ? {} : { status: next as FormStatus },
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
						<h1 className="text-xl font-semibold tracking-tight text-foreground">
							{activeStatus === "open"
								? "收集中"
								: activeStatus === "draft"
									? "草稿"
									: activeStatus === "closed"
										? "已关闭"
										: "全部表单"}
						</h1>
						<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
							<span>
								管理员创建表单并配置整改问题，发一条链接给所有责任人，各自打开选姓名拍照提交。
							</span>
							{reviewHighlight.count > 0 && reviewHighlight.firstFormId && (
								<Link
									to="/admin/forms/$formId"
									params={{ formId: reviewHighlight.firstFormId }}
									search={{ tab: "submissions" }}
									className="inline-flex items-center gap-0.5 font-medium text-warning hover:underline"
								>
									{reviewHighlight.count} 条整改待复核
									<ArrowRight className="size-3" />
								</Link>
							)}
						</p>
					</div>

					<Button
						size="sm"
						variant="primary"
						onPress={() => void navigate({ to: "/admin/forms/new" })}
					>
						<Plus className="size-4" />
						新建表单
					</Button>
				</div>

				{/* 筛选与搜索栏 */}
				<div className="mt-5 flex flex-wrap items-center justify-between gap-3">
					<Tabs
						selectedKey={activeStatus}
						onSelectionChange={(k) => handleSelectTab(String(k))}
					>
						<Tabs.ListContainer>
							<Tabs.List aria-label="按表单状态筛选">
								<Tabs.Tab id="all">
									全部
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="open">
									收集中
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="draft">
									草稿
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="closed">
									已关闭
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>
					</Tabs>

					<SearchField
						aria-label="搜索表单标题"
						value={search}
						onChange={setSearch}
						className="w-full sm:w-64"
					>
						<SearchField.Group>
							<SearchField.SearchIcon />
							<SearchField.Input placeholder="搜索表单标题…" />
							<SearchField.ClearButton />
						</SearchField.Group>
					</SearchField>
				</div>
			</header>

			{/* 表单数据表 */}
			<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 md:px-8">
				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-20 text-xs text-muted">
						<Spinner size="sm" />
						加载表单列表中…
					</div>
				) : filteredForms.length === 0 ? (
					<Card variant="secondary" className="py-16 text-center">
						<Card.Content className="items-center gap-2">
							<p className="text-sm font-semibold text-foreground">
								{search || activeStatus !== "all"
									? "没有符合条件的表单"
									: "还没有整改表单"}
							</p>
							<p className="text-xs text-muted">
								{search || activeStatus !== "all"
									? "尝试清空搜索条件或切换状态筛选"
									: "点击「新建表单」，导入名单并配置好整改问题即可发出共用链接"}
							</p>
							{!search && activeStatus === "all" && (
								<Button
									size="sm"
									variant="primary"
									onPress={() => void navigate({ to: "/admin/forms/new" })}
									className="mt-2"
								>
									<Plus className="size-4" />
									新建第一个表单
								</Button>
							)}
						</Card.Content>
					</Card>
				) : (
					<Card className="overflow-hidden p-0">
						<div className="overflow-x-auto">
							<table className="w-full min-w-[640px] border-collapse text-left">
								<thead>
									<tr className="border-b border-border bg-surface-secondary text-xs font-medium text-muted">
										<th className="px-4 py-3">表单</th>
										<th className="w-24 px-4 py-3">状态</th>
										<th className="w-56 px-4 py-3">整改进度</th>
										<th className="w-36 px-4 py-3">最近提交</th>
										<th className="w-28 px-4 py-3 text-right">操作</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border text-xs">
									{filteredForms.map((item) => {
										const pct = item.progress.completion_rate;
										return (
											<tr
												key={item.id}
												onClick={() => openFormTarget(item)}
												className="group cursor-pointer transition hover:bg-surface-secondary/70"
											>
												<td className="px-4 py-3.5">
													<div className="min-w-0">
														<p className="truncate text-sm font-medium text-foreground">
															{item.title}
														</p>
														<p className="mt-0.5 truncate text-xs text-muted">
															{item.description ||
																`${item.assignee_count} 位责任人 · ${item.progress.total} 条整改项`}
															{item.progress.rejected > 0 && (
																<span className="ml-2 font-medium text-danger">
																	· {item.progress.rejected}{" "}
																	条被驳回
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
														<span className="text-muted">
															{item.assignee_count > 0
																? `已导入 ${item.assignee_count} 位责任人`
																: "尚未发布"}
														</span>
													) : (
														<div className="space-y-1.5">
															<div className="flex items-center justify-between text-[11px]">
																<span className="font-medium text-foreground tabular-nums">
																	{item.progress.rectified} /{" "}
																	{item.progress.total} 项已完成
																</span>
																<span className="text-muted tabular-nums">
																	{pct}%
																</span>
															</div>
															<ProgressBar
																aria-label={`${item.title} 整改进度`}
																value={pct}
																size="sm"
																color={
																	pct === 100
																		? "success"
																		: "accent"
																}
															>
																<ProgressBar.Track>
																	<ProgressBar.Fill />
																</ProgressBar.Track>
															</ProgressBar>
														</div>
													)}
												</td>

												<td className="px-4 py-3.5 tabular-nums text-muted">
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
														>
															<Share2 className="size-3.5" />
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
					</Card>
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
