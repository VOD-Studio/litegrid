import { calendarDayDiff } from "@entities/form/model/due";
import type { AssigneeDTO, IssueDTO } from "@entities/form/model/types";

export type TaskAlertLevel = "completed" | "overdue" | "red" | "yellow" | "normal";
export type TaskCompletionFilter = "all" | "pending" | "in_progress" | "completed" | "rejected";

export interface TaskAlertInfo {
	level: TaskAlertLevel;
	label: string;
	shortLabel: string;
	daysLeft: number | null;
}

const DAY_MS = 86_400_000;

/** 格式化为本地 YYYY-MM-DD */
export function toISODate(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

/** 提取 ISO 时间戳或日期字符串的本地 YYYY-MM-DD */
export function extractISODate(value: string | null | undefined): string {
	if (!value) return "";
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return "";
	return toISODate(d);
}

/** 将 YYYY-MM-DD 解析为本地零点 Date */
export function parseLocalDate(iso: string | null | undefined): Date | null {
	const clean = extractISODate(iso);
	if (!clean) return null;
	const [y, m, d] = clean.split("-").map(Number);
	return new Date(y, m - 1, d);
}

/** 将 YYYY-MM-DD 转为后端可接受的 ISO 时间戳（保留自然日） */
export function dateInputToISO(isoDate: string): string | null {
	const clean = isoDate.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
	return `${clean}T00:00:00Z`;
}

/** 根据起始日期与持续天数（含首尾）自动计算截止日期（YYYY-MM-DD） */
export function calcDueDateByDuration(startISO: string, durationDays: number): string {
	const start = parseLocalDate(startISO) ?? new Date();
	const dur = Math.max(1, Math.min(365, Math.floor(durationDays) || 1));
	const due = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (dur - 1));
	return toISODate(due);
}

/** 根据起止日期反推持续天数（含首尾，至少 1 天） */
export function calcDurationDays(startISO: string, dueISO: string): number {
	const s = parseLocalDate(startISO);
	const e = parseLocalDate(dueISO);
	if (!s || !e) return 1;
	return Math.max(1, calendarDayDiff(s, e) + 1);
}

/** 偏移自然日返回 YYYY-MM-DD */
export function addDaysToISO(iso: string, delta: number): string {
	const base = parseLocalDate(iso) ?? new Date();
	const next = new Date(base.getTime() + delta * DAY_MS);
	return toISODate(next);
}

/** 计算一组任务进度百分比的算术平均值（四舍五入取整） */
export function computeAverageProgress(
	tasks: Array<Pick<IssueDTO, "progress_pct" | "status">>,
): number {
	if (tasks.length === 0) return 0;
	let sum = 0;
	for (const t of tasks) {
		const pct = getTaskProgressPct(t);
		sum += pct;
	}
	return Math.round(sum / tasks.length);
}

/** 读取任务有效进度百分比（兼容存量无 progress_pct 字段的记录） */
export function getTaskProgressPct(task: Pick<IssueDTO, "progress_pct" | "status">): number {
	if (typeof task.progress_pct === "number") {
		return Math.max(0, Math.min(100, Math.round(task.progress_pct)));
	}
	if (task.status === "rectified") return 100;
	if (task.status === "partial") return 50;
	return 0;
}

/** 派生任务完成状态（供普通用户任务清单状态筛选使用） */
export function getTaskCompletionState(
	task: Pick<IssueDTO, "progress_pct" | "status" | "rectification">,
): Exclude<TaskCompletionFilter, "all"> {
	if (task.status === "rejected" || task.rectification?.rejected_reason) {
		return "rejected";
	}
	const pct = getTaskProgressPct(task);
	if (pct >= 100 || task.status === "rectified") return "completed";
	if (pct > 0 || task.status === "partial") return "in_progress";
	return "pending";
}

/** 根据工作默认与任务独立红/黄预警天数计算实时截止提醒状态 */
export function computeTaskAlert(
	task: Pick<
		IssueDTO,
		| "due_at"
		| "progress_pct"
		| "status"
		| "rectification"
		| "warn_days_before"
		| "urgent_days_before"
		| "effective_warn_days"
		| "effective_urgent_days"
	>,
	projectWarnDays = 5,
	projectUrgentDays = 2,
	now: Date = new Date(),
): TaskAlertInfo {
	const pct = getTaskProgressPct(task);
	const isRejected = task.status === "rejected";
	if ((pct >= 100 || task.status === "rectified") && !isRejected) {
		const reviewed = Boolean(task.rectification?.reviewed_at);
		return {
			level: "completed",
			label: reviewed ? "已完成" : "已完成 · 待复核",
			shortLabel: "100%",
			daysLeft: null,
		};
	}
	const due = parseLocalDate(task.due_at);
	if (!due) {
		return { level: "normal", label: "未设截止", shortLabel: "无期限", daysLeft: null };
	}
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const left = calendarDayDiff(today, due);
	const warnDays = task.warn_days_before ?? task.effective_warn_days ?? projectWarnDays;
	const urgentDays = task.urgent_days_before ?? task.effective_urgent_days ?? projectUrgentDays;

	if (left < 0) {
		const late = Math.abs(left);
		return {
			level: "overdue",
			label: `已超期 ${late} 天`,
			shortLabel: `超期 ${late}天`,
			daysLeft: left,
		};
	}
	if (left <= urgentDays) {
		return {
			level: "red",
			label: left === 0 ? "今日截止" : `剩 ${left} 天`,
			shortLabel: left === 0 ? "今日截止" : `剩 ${left}天`,
			daysLeft: left,
		};
	}
	if (left <= warnDays) {
		return {
			level: "yellow",
			label: `剩 ${left} 天`,
			shortLabel: `剩 ${left}天`,
			daysLeft: left,
		};
	}
	return { level: "normal", label: `剩 ${left} 天`, shortLabel: `剩 ${left}天`, daysLeft: left };
}

/** 批量导入任务的文本行解析结果 */
export interface ParsedTaskLine {
	title: string;
	assigneeName: string;
	assigneeId: string | null;
	startDate: string;
	durationDays: number;
	dueDate: string;
	description: string;
}

/**
 * 解析批量导入任务多行文本：
 * 格式：`任务名称 | 负责人 | 开始日期(YYYY-MM-DD) | 持续天数 | 任务说明`
 * 也兼容 Tab 或逗号分隔。
 */
export function parseTaskImportLines(
	raw: string,
	assignees: AssigneeDTO[],
	todayISO: string = toISODate(new Date()),
): ParsedTaskLine[] {
	const byName = new Map(assignees.map((a) => [a.name.trim(), a.id]));
	const lines = raw
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);

	const result: ParsedTaskLine[] = [];
	for (const line of lines) {
		const parts = line.split(/[|｜\t,，]+/).map((p) => p.trim());
		const title = parts[0] ?? "";
		if (!title) continue;
		const assigneeName = parts[1] ?? "";
		const assigneeId = assigneeName ? (byName.get(assigneeName) ?? null) : null;
		const rawStart = parts[2] ?? "";
		const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : todayISO;
		const rawDur = Number.parseInt(parts[3] ?? "", 10);
		const durationDays = Number.isFinite(rawDur) && rawDur >= 1 && rawDur <= 365 ? rawDur : 5;
		const dueDate = calcDueDateByDuration(startDate, durationDays);
		const description = parts.slice(4).join(" ");
		result.push({
			title,
			assigneeName,
			assigneeId,
			startDate,
			durationDays,
			dueDate,
			description,
		});
	}
	return result;
}
