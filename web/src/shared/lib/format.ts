/** 将 0-100 百分比数值格式化为紧凑字符串（整数省略 .0，非整数保留 1 位小数）。 */
export function formatPercent(value: number | null | undefined, digits = 1): string {
	const safe = typeof value === "number" && Number.isFinite(value) ? value : 0;
	if (safe <= 0) return "0%";
	const rounded = Number(safe.toFixed(digits));
	return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(digits)}%`;
}
