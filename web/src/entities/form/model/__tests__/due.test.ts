import { describe, expect, it } from "vitest";
import { getDueInfo, lateDays } from "../due";

const now = new Date(2026, 11, 9, 14, 0); // 12 月 9 日 14:00（本地）

describe("getDueInfo", () => {
	it("已完全整改或不设期限时没有期限标记", () => {
		expect(getDueInfo(null, "pending", now)).toBeNull();
		expect(getDueInfo(new Date(2026, 11, 1).toISOString(), "rectified", now)).toBeNull();
	});

	it("未到期按自然日显示剩余天数，3 天内为紧迫", () => {
		expect(getDueInfo(new Date(2026, 11, 9, 18, 0).toISOString(), "pending", now)).toEqual({
			tone: "soon",
			days: 0,
			text: "今天到期",
		});
		expect(getDueInfo(new Date(2026, 11, 11, 9, 0).toISOString(), "partial", now)?.text).toBe(
			"剩 2 天",
		);
		expect(getDueInfo(new Date(2026, 11, 11, 9, 0).toISOString(), "partial", now)?.tone).toBe(
			"soon",
		);
		expect(getDueInfo(new Date(2026, 11, 14, 9, 0).toISOString(), "pending", now)?.tone).toBe(
			"far",
		);
	});

	it("过了期限时刻即超期，当天显示已超期，之后按天累计", () => {
		expect(getDueInfo(new Date(2026, 11, 9, 9, 0).toISOString(), "pending", now)?.text).toBe(
			"已超期",
		);
		const over = getDueInfo(new Date(2026, 11, 7, 18, 0).toISOString(), "rejected", now);
		expect(over).toEqual({ tone: "over", days: -2, text: "超期 2 天" });
	});
});

describe("lateDays", () => {
	it("按期提交为 0，晚交至少 1 天", () => {
		const due = new Date(2026, 11, 8, 18, 0).toISOString();
		expect(lateDays(due, new Date(2026, 11, 8, 9, 0).toISOString())).toBe(0);
		expect(lateDays(due, new Date(2026, 11, 8, 20, 0).toISOString())).toBe(1);
		expect(lateDays(due, new Date(2026, 11, 10, 9, 0).toISOString())).toBe(2);
		expect(lateDays(null, new Date().toISOString())).toBe(0);
	});
});
