/** 格式化 ISO 时间字符串为本地可读时间，空值返回占位符。 */
export function formatDateTime(value: string | null | undefined, empty = "—"): string {
	if (!value) return empty;
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return empty;
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 格式化字节数为人类可读体积。 */
export function formatBytes(bytes: number): string {
	if (!bytes || bytes <= 0) return "0 B";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
