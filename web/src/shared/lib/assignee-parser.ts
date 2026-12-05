/** 粘贴名单解析后的单条预览项 */
export interface ParsedAssigneeRow {
	/** 1-based 行序号 */
	index: number;
	name: string;
	label: string;
	/** ready: 可导入；duplicate: 名单内或已存在重复，将被忽略 */
	status: "ready" | "duplicate";
}

/**
 * 与后端 ParseAssigneeLines 保持一致的前端实时解析器。
 * 支持「姓名 部门」「姓名,部门」「姓名，部门」「姓名\t部门」「姓名（部门）」「姓名(部门)」。
 */
export function parseAssigneePaste(
	rawText: string,
	existingKeys: ReadonlySet<string> = new Set(),
): { rows: ParsedAssigneeRow[]; readyCount: number; duplicateCount: number } {
	const lines = rawText.replace(/\r\n/g, "\n").split("\n");
	const seen = new Set<string>(existingKeys);
	const rows: ParsedAssigneeRow[] = [];
	let readyCount = 0;
	let duplicateCount = 0;

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line) continue;

		let name = "";
		let label = "";
		if (line.includes("\t")) {
			const idx = line.indexOf("\t");
			name = line.slice(0, idx).trim();
			label = line.slice(idx + 1).trim();
		} else if (line.includes(",")) {
			const idx = line.indexOf(",");
			name = line.slice(0, idx).trim();
			label = line.slice(idx + 1).trim();
		} else if (line.includes("，")) {
			const idx = line.indexOf("，");
			name = line.slice(0, idx).trim();
			label = line.slice(idx + 1).trim();
		} else if (line.includes("（") && line.endsWith("）")) {
			const idx = line.indexOf("（");
			name = line.slice(0, idx).trim();
			label = line.slice(idx + 1, -1).trim();
		} else if (line.includes("(") && line.endsWith(")")) {
			const idx = line.indexOf("(");
			name = line.slice(0, idx).trim();
			label = line.slice(idx + 1, -1).trim();
		} else {
			const parts = line.split(/\s+/);
			if (parts.length >= 2) {
				name = parts[0] ?? "";
				label = parts.slice(1).join(" ");
			} else {
				name = line;
			}
		}

		if (!name) continue;
		const key = `${name}\u0000${label}`;
		const isDup = seen.has(key);
		if (isDup) {
			duplicateCount++;
		} else {
			seen.add(key);
			readyCount++;
		}
		rows.push({
			index: rows.length + 1,
			name,
			label,
			status: isDup ? "duplicate" : "ready",
		});
	}

	return { rows, readyCount, duplicateCount };
}
