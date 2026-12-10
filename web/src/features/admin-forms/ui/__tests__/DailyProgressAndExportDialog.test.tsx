import type {
	AssigneeProgressDTO,
	DailyProgressReportDTO,
	IssueDTO,
} from "@entities/form/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DailyProgressSection } from "../DailyProgressSection";
import { ExportDialog } from "../ExportDialog";
import { ExportDrawer, type ExportSubmitPayload } from "../ExportDrawer";

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const sampleReport: DailyProgressReportDTO = {
	due_stats: {
		overdue_count: 2,
		due_soon_count: 1,
		avg_rectify_days: 2.5,
		oldest_open_at: "2026-12-05T01:00:00Z",
	},
	from: "2026-12-01",
	to: "2026-12-08",
	earliest_issue_date: "2026-12-05",
	overall: {
		total: 58,
		rectified: 22,
		partial: 6,
		pending: 30,
		rejected: 0,
		completion_rate: 37,
		state: "in_progress",
	},
	unassigned_count: 0,
	period_summary: {
		created_count: 58,
		partial_count: 6,
		rectified_count: 24,
		net_rectified_count: 22,
		rejected_count: 0,
		active_days: 4,
		active_assignee_count: 3,
	},
	days: [
		{
			date: "2026-12-01",
			created_count: 0,
			partial_count: 0,
			rectified_count: 0,
			net_rectified_count: 0,
			rejected_count: 0,
			cumulative_total: 0,
			cumulative_rectified: 0,
			remaining_count: 0,
			completion_rate: 0,
			completion_rate_pct: 0,
		},
		{
			date: "2026-12-02",
			created_count: 0,
			partial_count: 0,
			rectified_count: 0,
			net_rectified_count: 0,
			rejected_count: 0,
			cumulative_total: 0,
			cumulative_rectified: 0,
			remaining_count: 0,
			completion_rate: 0,
			completion_rate_pct: 0,
		},
		{
			date: "2026-12-03",
			created_count: 0,
			partial_count: 0,
			rectified_count: 0,
			net_rectified_count: 0,
			rejected_count: 0,
			cumulative_total: 0,
			cumulative_rectified: 0,
			remaining_count: 0,
			completion_rate: 0,
			completion_rate_pct: 0,
		},
		{
			date: "2026-12-04",
			created_count: 0,
			partial_count: 0,
			rectified_count: 0,
			net_rectified_count: 0,
			rejected_count: 0,
			cumulative_total: 0,
			cumulative_rectified: 0,
			remaining_count: 0,
			completion_rate: 0,
			completion_rate_pct: 0,
		},
		{
			date: "2026-12-05",
			created_count: 58,
			partial_count: 0,
			rectified_count: 3,
			net_rectified_count: 3,
			rejected_count: 0,
			cumulative_total: 58,
			cumulative_rectified: 3,
			remaining_count: 55,
			completion_rate: 5,
			completion_rate_pct: 5.2,
		},
		{
			date: "2026-12-06",
			created_count: 0,
			partial_count: 0,
			rectified_count: 4,
			net_rectified_count: 4,
			rejected_count: 0,
			cumulative_total: 58,
			cumulative_rectified: 7,
			remaining_count: 51,
			completion_rate: 12,
			completion_rate_pct: 12.1,
		},
		{
			date: "2026-12-07",
			created_count: 0,
			partial_count: 3,
			rectified_count: 7,
			net_rectified_count: 5,
			rejected_count: 0,
			cumulative_total: 58,
			cumulative_rectified: 12,
			remaining_count: 46,
			completion_rate: 20,
			completion_rate_pct: 20.7,
		},
		{
			date: "2026-12-08",
			created_count: 0,
			partial_count: 3,
			rectified_count: 10,
			net_rectified_count: 10,
			rejected_count: 0,
			cumulative_total: 58,
			cumulative_rectified: 22,
			remaining_count: 36,
			completion_rate: 37,
			completion_rate_pct: 37.9,
		},
	],
	by_form: [],
	by_assignee: [
		{
			date: "2026-12-08",
			form_id: "f-1",
			form_title: "污水排查",
			assignee_id: "a-1",
			assignee_name: "鲁安",
			assignee_label: "东片区",
			partial_count: 1,
			rectified_count: 4,
			rejected_count: 0,
		},
	],
	assignee_summaries: [
		{
			form_id: "f-1",
			form_title: "污水排查",
			assignee_id: "a-1",
			assignee_name: "鲁安",
			assignee_label: "东片区",
			progress: {
				total: 9,
				rectified: 7,
				partial: 1,
				pending: 1,
				rejected: 0,
				completion_rate: 77,
				state: "in_progress",
			},
			completion_rate_pct: 77.8,
			task_share_pct: 15.5,
			overall_contribution_pct: 12.1,
			completed_share_pct: 31.8,
			period_rectified: 7,
			period_partial: 1,
			period_rejected: 0,
			first_assigned_at: "2026-12-05T01:00:00Z",
			first_submitted_at: "2026-12-05T08:00:00Z",
			latest_submitted_at: "2026-12-08T08:00:00Z",
			due_stats: {
				overdue_count: 0,
				due_soon_count: 0,
				avg_rectify_days: null,
				oldest_open_at: null,
			},
		},
		{
			form_id: "f-1",
			form_title: "污水排查",
			assignee_id: "a-2",
			assignee_name: "周伟",
			assignee_label: "",
			progress: {
				total: 6,
				rectified: 4,
				partial: 1,
				pending: 1,
				rejected: 0,
				completion_rate: 66,
				state: "in_progress",
			},
			completion_rate_pct: 66.7,
			task_share_pct: 10.3,
			overall_contribution_pct: 6.9,
			completed_share_pct: 18.2,
			period_rectified: 4,
			period_partial: 1,
			period_rejected: 0,
			first_assigned_at: "2026-12-05T01:00:00Z",
			first_submitted_at: "2026-12-06T08:00:00Z",
			latest_submitted_at: "2026-12-08T06:00:00Z",
			due_stats: {
				overdue_count: 0,
				due_soon_count: 0,
				avg_rectify_days: null,
				oldest_open_at: null,
			},
		},
	],
};

describe("每日进度报表工作台与导出弹窗修复", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("展示去重净达标口径、责任人 4 项占比、图表切换与快捷 ZIP 导出入口", () => {
		const onRangeChange = vi.fn();
		const onOpenPackageExport = vi.fn();
		const onSelectAssignee = vi.fn();

		render(
			<DailyProgressSection
				from="2026-12-01"
				to="2026-12-08"
				onRangeChange={onRangeChange}
				report={sampleReport}
				isLoading={false}
				exportUrl="/api/v1/admin/forms/f-1/progress/daily/export?from=2026-12-01&to=2026-12-08"
				onOpenPackageExport={onOpenPackageExport}
				onSelectAssignee={onSelectAssignee}
			/>,
		);

		// 去重差异提示（避免 24 vs 22 口径混淆）
		expect(screen.getByText(/区间提交过完全整改 24 题/)).toBeTruthy();

		// 默认展示责任人进度与占比表（鲁安：77.8% / 15.5% / 12.1% / 31.8%）
		expect(screen.getByText("鲁安")).toBeTruthy();
		expect(screen.getByText("77.8%")).toBeTruthy();
		expect(screen.getByText("15.5%")).toBeTruthy();
		expect(screen.getByText("12.1%")).toBeTruthy();
		expect(screen.getByText("31.8%")).toBeTruthy();

		// 点击责任人行触发筛选回调
		fireEvent.click(screen.getByText("鲁安"));
		expect(onSelectAssignee).toHaveBeenCalledWith("a-1");

		// 默认按所选日期范围完整展示（只看活跃日关闭，8 天全部显示），手动开启后折叠空白天
		const activeSwitch = screen.getByRole("switch", { name: "只看活跃日" }) as HTMLInputElement;
		expect(activeSwitch.checked).toBe(false);
		expect(screen.getByRole("tab", { name: /责任人×日期/ }).textContent).toContain("8 天");
		fireEvent.click(activeSwitch);
		expect(activeSwitch.checked).toBe(true);
		expect(screen.getByRole("tab", { name: /责任人×日期/ }).textContent).toContain("4 天");

		// 切换到责任人占比图与责任人对比图（均无滚动条、对齐设计稿横向堆叠条）
		fireEvent.click(screen.getByRole("tab", { name: "责任人占比" }));
		expect(screen.getByRole("tablist", { name: "占比口径" })).toBeTruthy();

		fireEvent.click(screen.getByRole("tab", { name: "责任人对比" }));
		expect(screen.getByRole("tablist", { name: "对比口径" })).toBeTruthy();
		expect(screen.getByText("7 / 9")).toBeTruthy();

		fireEvent.click(screen.getByRole("tab", { name: /责任人×日期/ }));
		expect(screen.getByText("当日合计")).toBeTruthy();

		// 快捷 ZIP 导出回调与「全部周期」预设
		fireEvent.click(screen.getByRole("button", { name: /导出明细与图/ }));
		expect(onOpenPackageExport).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole("tab", { name: "全部周期" }));
		expect(onRangeChange).toHaveBeenCalledWith("2026-12-05", expect.any(String));
	});

	it("汇总显示当前超期，超期与时效标签按超期数排序，日期改用范围选择器", async () => {
		const user = userEvent.setup();
		const onRangeChange = vi.fn();
		render(
			<DailyProgressSection
				from="2026-12-01"
				to="2026-12-08"
				onRangeChange={onRangeChange}
				report={{
					...sampleReport,
					assignee_summaries: sampleReport.assignee_summaries.map((r, i) =>
						i === 1
							? {
									...r,
									due_stats: {
										...r.due_stats,
										overdue_count: 2,
										due_soon_count: 1,
									},
								}
							: r,
					),
				}}
				isLoading={false}
				exportUrl="/export"
			/>,
		);
		expect(screen.getByText("当前超期")).toBeTruthy();
		expect(screen.getByText(/3 天内到期 1 · 平均 2.5 天整改/)).toBeTruthy();
		expect(screen.queryByLabelText("开始日期")).toBeNull();

		await user.click(screen.getByRole("tab", { name: /超期与时效/ }));
		const rows = screen.getAllByRole("row").slice(1);
		expect(rows[0].textContent).toContain("周伟");

		await user.click(screen.getByRole("button", { name: /12 月 1 日 – 12 月 8 日/ }));
		await user.click(await screen.findByRole("button", { name: /最近 7 天/ }));
		await user.click(screen.getByRole("button", { name: "应用" }));
		expect(onRangeChange).toHaveBeenCalledTimes(1);
	});

	it("单表单形态不嵌套外层卡片并展示活跃日开关与导出本表单进度表入口", () => {
		const onRangeChange = vi.fn();
		const { container } = render(
			<DailyProgressSection
				from="2026-12-01"
				to="2026-12-08"
				onRangeChange={onRangeChange}
				report={sampleReport}
				isLoading={false}
				exportUrl="/export"
				showInlineExport
			/>,
		);
		expect(container.querySelector(".card")).toBeNull();
		expect(screen.getByRole("tablist", { name: "快捷范围" })).toBeTruthy();
		expect(screen.getByRole("switch", { name: "只看活跃日" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "导出本表单进度表" }).getAttribute("href")).toBe(
			"/export",
		);
	});

	it("ExportDialog 对齐 UED 抽屉：支持责任人胶囊、只导出未指派、失败重试且重开自动重置", async () => {
		const posted: unknown[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/admin/forms/f-1/exports" && init?.method === "POST") {
				posted.push(JSON.parse(String(init.body ?? "{}")));
				return jsonResponse(
					{
						id: `job-${posted.length}`,
						status: "queued",
						filter: {},
						total_items: 1,
						processed_items: 0,
						archive_size_bytes: 0,
						downloadable: false,
						created_at: "2026-12-08T00:00:00Z",
					},
					202,
				);
			}
			if (url === "/api/v1/admin/forms/f-1/exports") {
				return jsonResponse({
					items: [
						{
							id: "job-failed",
							scope: "form",
							form_id: "f-1",
							requested_by: "u-1",
							filter: {
								assignee_ids: ["a-1"],
								statuses: ["rejected"],
							},
							status: "failed",
							total_items: 1,
							processed_items: 0,
							archive_size_bytes: 0,
							downloadable: false,
							error_message: "有 1 张照片读取超时",
							expires_at: null,
							created_at: "2026-12-08T00:00:00Z",
							completed_at: "2026-12-08T00:01:00Z",
						},
					],
				});
			}
			return jsonResponse({ items: [] });
		});

		const assignees: AssigneeProgressDTO[] = [
			{
				assignee: {
					id: "a-1",
					form_id: "f-1",
					name: "鲁安",
					label: "",
					display_name: "鲁安",
					sort_order: 1,
					created_at: "2026-12-05T00:00:00Z",
				},
				progress: {
					total: 1,
					rectified: 1,
					partial: 0,
					pending: 0,
					rejected: 0,
					completion_rate: 100,
					state: "completed",
				},
				latest_submitted_at: null,
			},
		];
		const issues: IssueDTO[] = [
			{
				id: "i-1",
				form_id: "f-1",
				assignee_id: "a-1",
				assignee_name: "鲁安",
				assignee_label: "",
				title: "题1",
				description: "说明1",
				status: "rectified",
				sort_order: 1,
				original_photos: [
					{
						media_id: "m1",
						sort_order: 0,
						width: 100,
						height: 100,
						thumb_url: "",
						full_url: "",
					},
					{
						media_id: "m2",
						sort_order: 1,
						width: 100,
						height: 100,
						thumb_url: "",
						full_url: "",
					},
				],
				rectification: null,
				due_at: null,
				due_overridden: false,
				created_at: "2026-12-05T00:00:00Z",
				updated_at: "2026-12-05T00:00:00Z",
			},
			{
				id: "i-2",
				form_id: "f-1",
				assignee_id: null,
				assignee_name: "",
				assignee_label: "",
				title: "未指派部分整改题",
				description: "",
				status: "partial",
				sort_order: 2,
				original_photos: [],
				rectification: null,
				due_at: null,
				due_overridden: false,
				created_at: "2026-12-05T00:00:00Z",
				updated_at: "2026-12-05T00:00:00Z",
			},
		];

		const qc = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
		});
		const { rerender } = render(
			<QueryClientProvider client={qc}>
				<ExportDialog
					open
					onClose={vi.fn()}
					formId="f-1"
					formTitle="污水排查"
					assignees={assignees}
					unassignedCount={1}
					issues={issues}
					dailyFrom="2026-12-05"
					dailyTo="2026-12-08"
				/>
			</QueryClientProvider>,
		);

		const drawer = screen.getByRole("dialog", { name: "打包照片与明细" });
		expect(drawer.textContent).toContain("预计包含 2 个问题、2 张照片");

		// 打开「只导出未指派」后，责任人胶囊置灰禁用，预计数变为 1 题、0 张照片
		const onlyUnassigned = screen.getByRole("switch", { name: /只导出未指派/ });
		fireEvent.click(onlyUnassigned);
		expect(drawer.textContent).toContain("预计包含 1 个问题、0 张照片");
		expect((screen.getByRole("button", { name: "鲁安" }) as HTMLButtonElement).disabled).toBe(
			true,
		);

		fireEvent.click(screen.getByRole("button", { name: "开始打包" }));
		await waitFor(() => expect(posted).toHaveLength(1));
		expect(posted[0]).toEqual({
			include_unassigned: true,
			unassigned_only: true,
			statuses: ["rectified", "partial", "pending", "rejected"],
			from: "2026-12-05",
			to: "2026-12-08",
		});

		// 失败任务应展示重试按钮，点击后按原筛选重新提交
		const retryBtn = await screen.findByRole("button", { name: "重试" });
		fireEvent.click(retryBtn);
		await waitFor(() => expect(posted).toHaveLength(2));
		expect(posted[1]).toEqual({
			assignee_ids: ["a-1"],
			statuses: ["rejected"],
		});

		// 关闭后重新打开，应自动复位为全选（2 个问题、2 张照片）
		rerender(
			<QueryClientProvider client={qc}>
				<ExportDialog
					open={false}
					onClose={vi.fn()}
					formId="f-1"
					formTitle="污水排查"
					assignees={assignees}
					unassignedCount={1}
					issues={issues}
					dailyFrom="2026-12-05"
					dailyTo="2026-12-08"
				/>
			</QueryClientProvider>,
		);
		rerender(
			<QueryClientProvider client={qc}>
				<ExportDialog
					open
					onClose={vi.fn()}
					formId="f-1"
					formTitle="污水排查"
					assignees={assignees}
					unassignedCount={1}
					issues={issues}
					dailyFrom="2026-12-05"
					dailyTo="2026-12-08"
				/>
			</QueryClientProvider>,
		);
		expect(screen.getByRole("dialog", { name: "打包照片与明细" }).textContent).toContain(
			"预计包含 2 个问题、2 张照片",
		);
	});

	it("ExportDrawer 跨表单模式支持责任人胶囊多选、清空/全选、关闭未指派与全部时间切换", async () => {
		const submitted: ExportSubmitPayload[] = [];
		render(
			<ExportDrawer
				open
				onClose={vi.fn()}
				scopeLabel="已选 2 个表单"
				assignees={[
					{
						key: "张建国",
						name: "张建国",
						assigneeIds: ["a-1", "a-1b"],
						counts: { rectified: 3, partial: 1, pending: 0, rejected: 0 },
					},
					{
						key: "赵敏",
						name: "赵敏",
						assigneeIds: ["a-2"],
						counts: { rectified: 2, partial: 0, pending: 2, rejected: 1 },
					},
				]}
				unassignedCount={4}
				unassignedCounts={{ rectified: 0, partial: 1, pending: 3, rejected: 0 }}
				from="2026-12-01"
				to="2026-12-09"
				jobs={[]}
				jobsLoading={false}
				isSubmitting={false}
				onStartExport={async (payload) => {
					submitted.push(payload);
				}}
				onRetryJob={async () => {}}
			/>,
		);

		const drawer = screen.getByRole("dialog", { name: "打包照片与明细" });
		// 全选 2 人 (4 + 5 = 9) + 未指派 4 = 13 题
		expect(drawer.textContent).toContain("预计包含 13 个问题");

		// 清空责任人后仅剩未指派 4 题，再单独选张建国 -> 4 + 4 = 8 题
		fireEvent.click(screen.getByRole("button", { name: "清空" }));
		expect(drawer.textContent).toContain("预计包含 4 个问题");
		fireEvent.click(screen.getByRole("button", { name: "张建国" }));
		expect(drawer.textContent).toContain("预计包含 8 个问题");

		// 关闭「包含未指派的问题」-> 4 题；切换到「全部时间」-> 不带 from/to
		fireEvent.click(screen.getByRole("switch", { name: /包含未指派的问题/ }));
		expect(drawer.textContent).toContain("预计包含 4 个问题");
		fireEvent.click(screen.getByRole("tab", { name: "全部时间" }));

		fireEvent.click(screen.getByRole("button", { name: "开始打包" }));
		await waitFor(() => expect(submitted).toHaveLength(1));
		expect(submitted[0]).toEqual({
			assignee_ids: ["a-1", "a-1b"],
			statuses: ["rectified", "partial", "pending", "rejected"],
		});
	});
});
