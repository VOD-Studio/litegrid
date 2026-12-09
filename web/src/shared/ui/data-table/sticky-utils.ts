import type { CSSProperties } from "react";
import type { DataTableColumn } from "./data-table-types";

/** 固定列偏移信息（移植自 violet @violet/ui sticky-utils）。 */
export interface StickyOffset {
	side: "left" | "right";
	offset: string;
	isLast: boolean;
}

export interface StickyProps {
	"data-sticky"?: "left" | "right";
	"data-sticky-edge"?: "";
	style?: CSSProperties;
}

export function computeStickyOffsets<T>(
	columns: DataTableColumn<T>[],
	widthMap?: Map<string, number>,
): Map<string, StickyOffset> {
	const map = new Map<string, StickyOffset>();

	let left = 0;
	let lastLeft: string | undefined;
	for (const col of columns) {
		if (col.sticky !== "left") continue;
		map.set(col.key, { side: "left", offset: `${left}px`, isLast: false });
		left += widthMap?.get(col.key) ?? parseWidth(col.width);
		lastLeft = col.key;
	}
	markLast(map, lastLeft);

	let right = 0;
	let lastRight: string | undefined;
	for (let i = columns.length - 1; i >= 0; i -= 1) {
		const col = columns[i];
		if (col?.sticky !== "right") continue;
		map.set(col.key, { side: "right", offset: `${right}px`, isLast: false });
		right += widthMap?.get(col.key) ?? parseWidth(col.width);
		lastRight = col.key;
	}
	markLast(map, lastRight);

	return map;
}

function markLast(map: Map<string, StickyOffset>, key: string | undefined) {
	if (key === undefined) return;
	const offset = map.get(key);
	if (offset) map.set(key, { ...offset, isLast: true });
}

export function stickyProps(offset: StickyOffset | undefined): StickyProps {
	if (!offset) return {};
	return {
		"data-sticky": offset.side,
		"data-sticky-edge": offset.isLast ? "" : undefined,
		style: offset.side === "left" ? { left: offset.offset } : { right: offset.offset },
	};
}

function parseWidth(width?: string): number {
	if (!width) return 0;
	const matched = width.match(/^(\d+(?:\.\d+)?)px$/);
	return matched ? Number(matched[1]) : 0;
}
