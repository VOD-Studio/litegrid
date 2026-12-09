import type { IssueStatus } from "./types";

/** 期限紧迫度：over 已超期；soon 3 天内到期（含今天）；far 更远。 */
export type DueTone = "over" | "soon" | "far";

export interface DueInfo {
	tone: DueTone;
	/** 距期限的自然日差：负数为已超期天数，0 为今天到期 */
	days: number;
	text: string;
}

const DAY = 86_400_000;

/** 两个时刻按本地自然日相差的天数（b − a）。 */
export function calendarDayDiff(a: Date, b: Date): number {
	const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
	const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
	return Math.round((db - da) / DAY);
}

/**
 * 问题当前的期限状态；已完全整改或不设期限时返回 null。
 * 过了期限时刻即超期（当天显示「已超期」，之后「超期 N 天」）；未到期按本地自然日显示「今天到期」「剩 N 天」。
 */
export function getDueInfo(
	dueAt: string | null,
	status: IssueStatus,
	now: Date = new Date(),
): DueInfo | null {
	if (!dueAt || status === "rectified") return null;
	const due = new Date(dueAt);
	if (Number.isNaN(due.getTime())) return null;
	// 与后端口径一致：过了期限时刻即算超期；天数按本地自然日计
	if (due.getTime() < now.getTime()) {
		const late = calendarDayDiff(due, now);
		return { tone: "over", days: -late, text: late >= 1 ? `超期 ${late} 天` : "已超期" };
	}
	const days = calendarDayDiff(now, due);
	if (days === 0) return { tone: "soon", days: 0, text: "今天到期" };
	return { tone: days <= 2 ? "soon" : "far", days, text: `剩 ${days} 天` };
}

/** 提交晚于期限的天数（按自然日，至少 1）；按期提交或不设期限返回 0。 */
export function lateDays(dueAt: string | null, submittedAt: string | null): number {
	if (!dueAt || !submittedAt) return 0;
	const due = new Date(dueAt);
	const sub = new Date(submittedAt);
	if (sub.getTime() <= due.getTime()) return 0;
	return Math.max(1, calendarDayDiff(due, sub));
}
