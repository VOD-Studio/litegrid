import type { AssigneeDTO } from "@entities/form/model/types";
import { describe, expect, it } from "vitest";
import {
	calcDueDateByDuration,
	calcDurationDays,
	computeAverageProgress,
	computeTaskAlert,
	getTaskCompletionState,
	parseTaskImportLines,
} from "../deadline";

describe("project deadline and duration helpers", () => {
	it("computes due date from start date and inclusive duration days", () => {
		expect(calcDueDateByDuration("2026-12-17", 1)).toBe("2026-12-17");
		expect(calcDueDateByDuration("2026-12-17", 5)).toBe("2026-12-21");
		expect(calcDurationDays("2026-12-17", "2026-12-21")).toBe(5);
	});

	it("computes arithmetic mean progress across tasks", () => {
		expect(computeAverageProgress([])).toBe(0);
		expect(
			computeAverageProgress([
				{ progress_pct: 50, status: "partial" },
				{ progress_pct: 100, status: "rectified" },
			]),
		).toBe(75);
		expect(
			computeAverageProgress([
				{ progress_pct: 0, status: "pending" },
				{ progress_pct: 40, status: "partial" },
				{ progress_pct: 100, status: "rectified" },
			]),
		).toBe(47);
	});

	it("evaluates custom yellow/red/overdue/completed deadline alert levels", () => {
		const now = new Date(2026, 11, 17, 10, 0, 0);

		const overdue = computeTaskAlert(
			{
				due_at: "2026-12-15T00:00:00Z",
				progress_pct: 70,
				status: "partial",
				rectification: null,
			},
			5,
			2,
			now,
		);
		expect(overdue.level).toBe("overdue");
		expect(overdue.label).toBe("已超期 2 天");

		const red = computeTaskAlert(
			{
				due_at: "2026-12-19T00:00:00Z",
				progress_pct: 30,
				status: "partial",
				rectification: null,
			},
			5,
			2,
			now,
		);
		expect(red.level).toBe("red");

		const yellow = computeTaskAlert(
			{
				due_at: "2026-12-21T00:00:00Z",
				progress_pct: 30,
				status: "partial",
				rectification: null,
			},
			5,
			2,
			now,
		);
		expect(yellow.level).toBe("yellow");

		const customOverride = computeTaskAlert(
			{
				due_at: "2026-12-23T00:00:00Z",
				progress_pct: 30,
				status: "partial",
				rectification: null,
				warn_days_before: 7,
				urgent_days_before: 3,
			},
			5,
			2,
			now,
		);
		expect(customOverride.level).toBe("yellow");

		const completed = computeTaskAlert(
			{
				due_at: "2026-12-15T00:00:00Z",
				progress_pct: 100,
				status: "rectified",
				rectification: null,
			},
			5,
			2,
			now,
		);
		expect(completed.level).toBe("completed");
	});

	it("classifies member task completion states accurately", () => {
		expect(
			getTaskCompletionState({ progress_pct: 0, status: "pending", rectification: null }),
		).toBe("pending");
		expect(
			getTaskCompletionState({ progress_pct: 45, status: "partial", rectification: null }),
		).toBe("in_progress");
		expect(
			getTaskCompletionState({ progress_pct: 100, status: "rectified", rectification: null }),
		).toBe("completed");
		expect(
			getTaskCompletionState({ progress_pct: 80, status: "rejected", rectification: null }),
		).toBe("rejected");
	});

	it("parses multi-line batch task import rows with member matching and auto due date", () => {
		const members: AssigneeDTO[] = [
			{
				id: "a-1",
				form_id: "f-1",
				name: "林晨",
				label: "弱电组",
				display_name: "林晨（弱电组）",
				sort_order: 1,
				created_at: "",
			},
		];
		const parsed = parseTaskImportLines(
			"A栋闸机安装 | 林晨 | 2026-12-17 | 4 | 完成4通道安装\n未知人员任务 | 王五 | 2026-12-18 | 2 | 备注",
			members,
			"2026-12-17",
		);
		expect(parsed).toHaveLength(2);
		expect(parsed[0]).toMatchObject({
			title: "A栋闸机安装",
			assigneeId: "a-1",
			startDate: "2026-12-17",
			durationDays: 4,
			dueDate: "2026-12-20",
			description: "完成4通道安装",
		});
		expect(parsed[1].assigneeId).toBeNull();
		expect(parsed[1].dueDate).toBe("2026-12-19");
	});
});
