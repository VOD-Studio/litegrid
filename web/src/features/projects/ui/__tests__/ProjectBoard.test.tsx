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
				logs={[]}
				onEdit={onEdit}
			/>,
		);
		expect(screen.getByText("截止提醒规则")).toBeTruthy();
		expect(screen.getByText(/前 7 天黄 \/ 前 3 天红/)).toBeTruthy();
	});
});

describe("MultiTaskComposerSheet", () => {
	it("supports adding multiple tasks via paste/Enter and submits structured payloads", async () => {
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

		fireEvent.click(screen.getByRole("button", { name: /一键创建 3 条任务/ }));

		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledTimes(1);
		});
		const items = onSubmit.mock.calls[0][0];
		expect(items).toHaveLength(3);
		expect(items[0].title).toBe("接口联调");
		expect(items[0].assignee_id).toBe("a-1");
		expect(items[0].start_at).toBeTruthy();
		expect(items[0].due_at).toBeTruthy();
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
});
