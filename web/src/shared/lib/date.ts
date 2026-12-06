/** 格式化 ISO 时间字符串为本地可读时间，空值返回占位符。 */
export function formatDateTime(value: string | null | undefined, empty = "—"): string {
	if (!value) return empty;
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return empty;
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 格式化为简洁相对时间（如「刚刚」「12 分钟前」「今天 14:20」「昨天 18:05」「12-03」）。 */
export function formatRelativeTime(value: string | null | undefined, empty = "—"): string {
	if (!value) return empty;
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return empty;
	const now = new Date();
	const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
	const pad = (n: number) => String(n).padStart(2, "0");
	const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
	if (diffSec < 60 && diffSec >= 0) return "刚刚";
	if (diffSec < 3600 && diffSec >= 0) return `${Math.floor(diffSec / 60)} 分钟前`;
	const sameDay =
		d.getFullYear() === now.getFullYear() &&
		d.getMonth() === now.getMonth() &&
		d.getDate() === now.getDate();
	if (sameDay) return `今天 ${hm}`;
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	const isYesterday =
		d.getFullYear() === yesterday.getFullYear() &&
		d.getMonth() === yesterday.getMonth() &&
		d.getDate() === yesterday.getDate();
	if (isYesterday) return `昨天 ${hm}`;
	if (d.getFullYear() === now.getFullYear()) {
		return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
	}
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 格式化字节数为人类可读体积。 */
export function formatBytes(bytes: number): string {
	if (!bytes || bytes <= 0) return "0 B";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 将 Date 格式化为 YYYY-MM-DD（本地时区，用于日期选择器与每日报表查询参数）。 */
export function formatLocalISODate(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 返回相对今天偏移 offsetDays 天的 YYYY-MM-DD 字符串（如 -6 表示 6 天前）。 */
export function offsetLocalISODate(offsetDays: number, base = new Date()): string {
	const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
	d.setDate(d.getDate() + offsetDays);
	return formatLocalISODate(d);
}
