import type { AdminDTO } from "@entities/admin/model/types";
import type { AssigneeDTO, IssueDTO, TaskProgressLogDTO } from "@entities/form/model/types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MultiTaskComposerSheet } from "../MultiTaskComposerSheet";
import { ProjectGanttChart } from "../ProjectGanttChart";
import { TaskProgressDrawer } from "../TaskProgressDrawer";

const sampleAssignees: AssigneeDTO[] = [
	{
		id: "a-1",
		form_id: "p-1",
		name: "林晨",
		label: "前端组",
		display_name: "林晨（前端组）",
		sort_order: 1,
		created_at: "2026-12-01T00:00:00Z",
	},
	{
		id: "a-2",
		form_id: "p-1",
		name: "苏晴",
		label: "后端组",
		display_name: "苏晴（后端组）",
		sort_order: 2,
		created_at: "2026-12-01T00:00:00Z",
	},
];

function makeTask(overrides: Partial<IssueDTO> = {}): IssueDTO {
	return {
		id: "t-1",
		form_id: "p-1",
		assignee_id: "a-1",
		assignee_name: "林晨",
		assignee_label: "前端组",
		title: "完成核心甘特图视图",
		description: "支持日/周刻度切换与拖拽排期",
		status: "partial",
		sort_order: 1,
		original_photos: [],
		rectification: null,
		start_at: "2026-12-10T00:00:00Z",
		due_at: "2026-12-20T00:00:00Z",
		due_overridden: false,
		created_by_role: "admin",
		warn_days_before: null,
		urgent_days_before: null,
		effective_warn_days: 5,
		effective_urgent_days: 2,
		progress_pct: 40,
		created_at: "2026-12-10T00:00:00Z",
		updated_at: "2026-12-12T00:00:00Z",
		...overrides,
	};
}

const sampleLogs: TaskProgressLogDTO[] = [
	{
		id: "log-1",
		form_id: "p-1",
		issue_id: "t-1",
		assignee_id: "a-1",
		actor_name: "林晨",
		prev_progress_pct: 0,
		progress_pct: 40,
		note: "已完成基础时间轴渲染",
		photos: [],
		created_at: "2026-12-12T09:00:00Z",
	},
];

describe("TaskProgressDrawer", () => {
	it("syncs slider, manual percentage input, and presets, and hides alert rules for members", async () => {
		const onSubmitProgress = vi.fn().mockResolvedValue(undefined);
		const onEdit = vi.fn();

		render(
			<TaskProgressDrawer
				task={makeTask({ created_by_role: "admin" })}
				open
				onClose={vi.fn()}
				viewerRole="member"
				uploadUrl="/api/v1/me/projects/p-1/media"
				logs={sampleLogs}
				onSubmitProgress={onSubmitProgress}
				onEdit={onEdit}
			/>,
		);

		// 普通用户端隐藏「截止提醒规则」字段，且管理员指派任务不可编辑
		expect(screen.queryByText("截止提醒规则")).toBeNull();
		expect(screen.queryByText("这是您自建的任务，可修改起止时间或删除")).toBeNull();
		expect(screen.getByText("已完成基础时间轴渲染")).toBeTruthy();

		const slider = screen.getByLabelText("完成进度百分比滑动条") as HTMLInputElement;
		const numInput = screen.getByLabelText("手动填写完成进度百分比") as HTMLInputElement;
		expect(slider.value).toBe("40");
		expect(numInput.value).toBe("40");

		// 滑动条改动同步到数字输入框
		fireEvent.change(slider, { target: { value: "65" } });
		expect(numInput.value).toBe("65");

		// 手动输入同步到滑动条
		fireEvent.change(numInput, { target: { value: "85" } });
		expect(slider.value).toBe("85");

		// 点击快捷预设 100%
		fireEvent.click(screen.getByRole("button", { name: "100%" }));
		expect(slider.value).toBe("100");
		expect(numInput.value).toBe("100");

		// 填报说明并提交
		const noteBox = screen.getByPlaceholderText(/填写本次完成的工作内容/);
		fireEvent.change(noteBox, { target: { value: "全部验收通过" } });
		fireEvent.click(screen.getByRole("button", { name: /提交工作进度（更新至 100%）/ }));

		await waitFor(() => {
			expect(onSubmitProgress).toHaveBeenCalledWith(100, "全部验收通过", []);
		});
	});

	it("allows editing member self-created tasks and shows alert rules for admin", () => {
		const onEdit = vi.fn();
		const { rerender } = render(
			<TaskProgressDrawer
				task={makeTask({ created_by_role: "member" })}
				open
				onClose={vi.fn()}
				viewerRole="member"
				uploadUrl="/api/v1/me/projects/p-1/media"
				logs={[]}
				onEdit={onEdit}
			/>,
		);

		expect(screen.getByText("这是您自建的任务，可修改起止时间或删除")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "编辑" }));
		expect(onEdit).toHaveBeenCalledTimes(1);

		rerender(
			<TaskProgressDrawer
				task={makeTask({ warn_days_before: 7, urgent_days_before: 3 })}
				open
				onClose={vi.fn()}
				viewerRole="admin"
				uploadUrl="/api/v1/admin/forms/p-1/media"
				logs={[
					...sampleLogs,
					{
						id: "log-reassign",
						form_id: "p-1",
						issue_id: "t-1",
						assignee_id: "a-2",
						actor_name: "超级管理员",
						prev_progress_pct: 40,
						progress_pct: 40,
						note: "【任务转派】由「林晨」转派给「苏晴」",
						photos: [],
						created_at: "2026-12-13T10:00:00Z",
					},
				]}
				onEdit={onEdit}
				onReassign={vi.fn()}
				onSubmitProgress={vi.fn().mockResolvedValue(undefined)}
			/>,
		);
		expect(screen.getByText("截止提醒规则")).toBeTruthy();
		expect(screen.getByText(/前 7 天黄 \/ 前 3 天红/)).toBeTruthy();
		expect(screen.getByText("任务转派")).toBeTruthy();
		expect(screen.getByText("填报 / 更新任务进度")).toBeTruthy();
		expect(screen.getByRole("button", { name: /转派/ })).toBeTruthy();
	});

	it("allows admin to submit task progress directly", async () => {
		const onSubmitProgress = vi.fn().mockResolvedValue(undefined);
		render(
			<TaskProgressDrawer
				task={makeTask({ progress_pct: 30 })}
				open
				onClose={vi.fn()}
				viewerRole="admin"
				uploadUrl="/api/v1/admin/forms/p-1/media"
				logs={[]}
				onSubmitProgress={onSubmitProgress}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "75%" }));
		const noteBox = screen.getByPlaceholderText(/填写本次完成的工作内容/);
		fireEvent.change(noteBox, { target: { value: "管理员现场核验完成 75%" } });
		fireEvent.click(screen.getByRole("button", { name: /提交工作进度（更新至 75%）/ }));

		await waitFor(() => {
			expect(onSubmitProgress).toHaveBeenCalledWith(75, "管理员现场核验完成 75%", []);
		});
	});
});

describe("MultiTaskComposerSheet", () => {
	it("supports batch-assigning multiple tasks to a single selected user", async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		render(
			<MultiTaskComposerSheet
				open
				onClose={vi.fn()}
				mode="admin"
				uploadUrl="/api/v1/admin/forms/p-1/media"
				assignees={sampleAssignees}
				defaultAssigneeId="a-1"
				onSubmit={onSubmit}
			/>,
		);

		// 默认处于「批量指派给指定用户」模式，下拉选择目标成员苏晴（a-2）
		const targetBtn = screen.getByRole("button", { name: "目标负责人" });
		fireEvent.click(targetBtn);
		fireEvent.click(screen.getByRole("option", { name: /苏晴/ }));

		const quickInput = screen.getByPlaceholderText(/输入任务标题按回车连加/);

		// 模拟一次粘贴多行任务名自动拆条
		fireEvent.paste(quickInput, {
			clipboardData: {
				getData: () => "接口联调\n前端页面联调\n上线前压测",
			},
		});

		await waitFor(() => {
			expect(screen.getByDisplayValue("接口联调")).toBeTruthy();
			expect(screen.getByDisplayValue("前端页面联调")).toBeTruthy();
			expect(screen.getByDisplayValue("上线前压测")).toBeTruthy();
		});

		fireEvent.click(screen.getByRole("button", { name: /一键指派 3 条任务/ }));

		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledTimes(1);
		});
		const items = onSubmit.mock.calls[0][0];
		expect(items).toHaveLength(3);
		expect(items[0].title).toBe("接口联调");
		expect(items[0].assignee_id).toBe("a-2");
		expect(items[1].assignee_id).toBe("a-2");
		expect(items[2].assignee_id).toBe("a-2");
		expect(items[0].start_at).toBeTruthy();
		expect(items[0].due_at).toBeTruthy();
	});

	it("allows searching and creating a new user inline when work has no assignees", async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		const onQuickAddUser = vi.fn().mockResolvedValue({
			id: "a-new",
			form_id: "p-1",
			name: "陈默",
			label: "实施组",
			display_name: "陈默（实施组）",
			sort_order: 1,
			created_at: "2026-12-22T00:00:00Z",
		} satisfies AssigneeDTO);

		render(
			<MultiTaskComposerSheet
				open
				onClose={vi.fn()}
				mode="admin"
				uploadUrl="/api/v1/admin/forms/p-1/media"
				assignees={[]}
				onQuickAddUser={onQuickAddUser}
				onSubmit={onSubmit}
			/>,
		);

		// 先填写一条任务，验证新增用户过程中草稿不会丢失
		const taskInput = screen.getByPlaceholderText("任务名称 *");
		fireEvent.change(taskInput, { target: { value: "现场设备通电测试" } });

		// 打开目标用户下拉框，搜索未命中的姓名并点击「新增用户「陈默」」自动带入姓名
		const targetBtn = screen.getByRole("button", { name: "目标负责人" });
		fireEvent.click(targetBtn);
		fireEvent.change(screen.getByLabelText("搜索目标用户"), { target: { value: "陈默" } });
		fireEvent.click(screen.getByRole("button", { name: /新增用户「陈默」/ }));

		expect((screen.getByLabelText("新增用户姓名") as HTMLInputElement).value).toBe("陈默");
		fireEvent.change(screen.getByLabelText("新增用户手机号"), {
			target: { value: "13900139000" },
		});
		fireEvent.change(screen.getByLabelText("新增用户部门"), { target: { value: "实施组" } });
		fireEvent.click(screen.getByRole("button", { name: "保存并选中" }));

		await waitFor(() => {
			expect(onQuickAddUser).toHaveBeenCalledWith({
				display_name: "陈默",
				phone: "13900139000",
				department: "实施组",
				password: "",
			});
		});

		// 新增后自动回选该用户且草稿任务仍在，直接一键指派
		await waitFor(() => {
			expect(targetBtn.textContent).toContain("陈默（实施组）");
		});
		expect(screen.getByDisplayValue("现场设备通电测试")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /一键指派 1 条任务/ }));
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledTimes(1);
		});
		expect(onSubmit.mock.calls[0][0][0]).toEqual(
			expect.objectContaining({
				title: "现场设备通电测试",
				assignee_id: "a-new",
			}),
		);
	});

	it("allows searching and assigning tasks to any admin user from systemUsers", async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		const systemUsers: AdminDTO[] = [
			{
				id: "u-zhou",
				username: "u_zhou",
				display_name: "周明",
				phone: "13800138888",
				department: "测试组",
				role: "member",
				disabled: false,
				created_at: "2026-12-01T00:00:00Z",
				updated_at: "2026-12-01T00:00:00Z",
			},
		];

		render(
			<MultiTaskComposerSheet
				open
				onClose={vi.fn()}
				mode="admin"
				uploadUrl="/api/v1/admin/forms/p-1/media"
				assignees={sampleAssignees}
				systemUsers={systemUsers}
				defaultAssigneeId="a-1"
				onSubmit={onSubmit}
			/>,
		);

		const targetBtn = screen.getByRole("button", { name: "目标负责人" });
		fireEvent.click(targetBtn);

		// 按手机号搜索「用户管理」中尚未加入本工作的用户
		fireEvent.change(screen.getByLabelText("搜索目标用户"), { target: { value: "138888" } });
		const zhouOption = screen.getByRole("option", { name: /周明/ });
		expect(zhouOption.textContent).toContain("用户库");
		fireEvent.click(zhouOption);

		expect(targetBtn.textContent).toContain("周明（测试组）");

		const taskInput = screen.getByPlaceholderText("任务名称 *");
		fireEvent.change(taskInput, { target: { value: "回归验收测试" } });

		fireEvent.click(screen.getByRole("button", { name: /一键指派 1 条任务/ }));

		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledTimes(1);
		});
		expect(onSubmit.mock.calls[0][0][0]).toEqual(
			expect.objectContaining({
				title: "回归验收测试",
				assignee_id: null,
				assignee_user_id: "u-zhou",
			}),
		);
	});
});

describe("ProjectGanttChart", () => {
	it("renders tasks, switches zoom modes, and triggers task selection", () => {
		const onSelect = vi.fn();
		const tasks = [
			makeTask({ id: "t-1", title: "需求梳理", progress_pct: 100, status: "rectified" }),
			makeTask({
				id: "t-2",
				title: "数据库迁移",
				assignee_id: "a-2",
				assignee_name: "苏晴",
				progress_pct: 25,
			}),
		];

		render(
			<ProjectGanttChart tasks={tasks} assignees={sampleAssignees} onSelectTask={onSelect} />,
		);

		expect(screen.getByText("需求梳理")).toBeTruthy();
		expect(screen.getByText("数据库迁移")).toBeTruthy();

		// 切换周览
		fireEvent.click(screen.getByRole("button", { name: "周览" }));

		// 点击任务触发回调
		fireEvent.click(screen.getByText("需求梳理"));
		expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "t-1" }));
	});

	it("groups cross-container tasks into per-person swimlanes when assignees list is empty", () => {
		const tasks = [
			makeTask({
				id: "t-a",
				form_id: "f-1",
				assignee_id: "old-a1",
				assignee_user_id: "u-1",
				assignee_name: "林晨",
				assignee_label: "研发组",
				title: "接口开发",
				progress_pct: 50,
			}),
			makeTask({
				id: "t-b",
				form_id: "f-2",
				assignee_id: "old-a2",
				assignee_user_id: "u-1",
				assignee_name: "林晨",
				assignee_label: "研发组",
				title: "联调自测",
				progress_pct: 100,
				status: "rectified",
			}),
			makeTask({
				id: "t-c",
				form_id: "f-2",
				assignee_id: null,
				assignee_user_id: null,
				assignee_name: "",
				assignee_label: "",
				title: "未指派任务",
				progress_pct: 0,
				status: "pending",
			}),
		];

		render(<ProjectGanttChart tasks={tasks} groupByMember onSelectTask={vi.fn()} />);

		expect(screen.getByText(/林晨（研发组） · 2 项 · 均进度 75%/)).toBeTruthy();
		expect(screen.getByText(/待认领 \/ 未指派 · 1 项/)).toBeTruthy();
	});
});
