import { cn } from "@shared/lib/cn";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import { type CSSProperties, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { ScrollArea } from "./ScrollArea";

/** 通用数据表格列定义（对齐 violet DataTable）。 */
export interface DataTableColumn<T> {
	key: string;
	header: ReactNode;
	/** 自定义单元格内容；省略时读取 row[accessorKey] */
	cell?: (row: T, index: number) => ReactNode;
	accessorKey?: keyof T;
	/** 合计行单元格内容；至少一列提供时渲染 tfoot */
	footer?: ReactNode;
	align?: "left" | "center" | "right";
	/** 列宽（建议固定列传 px 以精确计算吸边偏移） */
	width?: string;
	/** 最小列宽（用于汇总最小表格总宽，默认 96） */
	minWidth?: number;
	sticky?: "left" | "right";
	sortable?: boolean;
	headerTitle?: string;
	className?: string;
	headerClassName?: string;
	cellClassName?: string;
	footerClassName?: string;
}

/** 表格受控排序态。 */
export interface DataTableSort {
	key: string;
	order: "asc" | "desc";
}

/** 表格分页配置（客户端或服务端分页共用）。 */
export interface DataTablePagination {
	page: number;
	pageSize: number;
	total: number;
	onChange: (page: number, pageSize: number) => void;
	pageSizeOptions?: number[];
	hidePageSizeSelect?: boolean;
}

export interface DataTableProps<T> {
	columns: DataTableColumn<T>[];
	data: T[];
	keyExtractor: (row: T, index: number) => string;
	caption?: string;
	sort?: DataTableSort | null;
	onSortChange?: (next: DataTableSort) => void;
	pagination?: DataTablePagination;
	onRowClick?: (row: T) => void;
	rowClassName?: (row: T) => string | undefined;
	/** 行密度：comfortable 表头 38 / 行 52；compact 表头 34 / 行 40 */
	density?: "comfortable" | "compact";
	/** 为横向溢出表格显示左右悬浮翻页圆钮（如责任人×日期矩阵） */
	horizontalPager?: boolean;
	/** 表格滚动区附加类名（如 max-h-[440px]） */
	scrollClassName?: string;
	emptyTitle?: string;
	emptyDescription?: string;
	className?: string;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

function parsePx(value: string | undefined): number | null {
	if (!value) return null;
	const match = value.match(/^(\d+(?:\.\d+)?)px$/);
	return match ? Number(match[1]) : null;
}

function buildPageList(page: number, totalPages: number): Array<number | "ellipsis"> {
	if (totalPages <= 7) {
		return Array.from({ length: totalPages }, (_, idx) => idx + 1);
	}
	const out: Array<number | "ellipsis"> = [1];
	const start = Math.max(2, page - 1);
	const end = Math.min(totalPages - 1, page + 1);
	if (start > 2) out.push("ellipsis");
	for (let p = start; p <= end; p++) out.push(p);
	if (end < totalPages - 1) out.push("ellipsis");
	out.push(totalPages);
	return out;
}

/**
 * 后台统一数据表格（设计对齐 violet DataTable）：
 * 无外层卡片壳、白底吸顶表头、细线分隔、排序箭头、固定列吸边与横滚边缘渐隐、合计行与分页栏。
 */
export function DataTable<T>({
	columns,
	data,
	keyExtractor,
	caption,
	sort,
	onSortChange,
	pagination,
	onRowClick,
	rowClassName,
	density = "comfortable",
	horizontalPager = false,
	scrollClassName,
	emptyTitle = "暂无数据",
	emptyDescription,
	className,
}: DataTableProps<T>) {
	const rootRef = useRef<HTMLDivElement>(null);
	const scrollerRef = useRef<HTMLDivElement | null>(null);
	const [canScrollLeft, setCanScrollLeft] = useState(false);
	const [canScrollRight, setCanScrollRight] = useState(false);

	const { stickyOffsets, lastLeftStickyKey, firstRightStickyKey, minTableWidth, hasFooter } =
		useMemo(() => {
			const offsets = new Map<string, { side: "left" | "right"; px: number }>();
			let leftAcc = 0;
			let lastLeft: string | null = null;
			for (const col of columns) {
				if (col.sticky === "left") {
					offsets.set(col.key, { side: "left", px: leftAcc });
					leftAcc += parsePx(col.width) ?? col.minWidth ?? 120;
					lastLeft = col.key;
				}
			}
			let rightAcc = 0;
			let firstRight: string | null = null;
			for (let i = columns.length - 1; i >= 0; i--) {
				const col = columns[i];
				if (col.sticky === "right") {
					offsets.set(col.key, { side: "right", px: rightAcc });
					rightAcc += parsePx(col.width) ?? col.minWidth ?? 96;
					firstRight = col.key;
				}
			}
			const minW = columns.reduce(
				(sum, col) => sum + (parsePx(col.width) ?? col.minWidth ?? 96),
				0,
			);
			const footerExists = columns.some((c) => c.footer !== undefined);
			return {
				stickyOffsets: offsets,
				lastLeftStickyKey: lastLeft,
				firstRightStickyKey: firstRight,
				minTableWidth: minW,
				hasFooter: footerExists,
			};
		}, [columns]);

	const syncScrollState = useCallback(() => {
		const root = rootRef.current;
		const el = scrollerRef.current;
		if (!root || !el) return;
		const left = el.scrollLeft > 1;
		const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 1;
		root.toggleAttribute("data-scrolled-start", left);
		root.toggleAttribute("data-scrolled-end", right);
		if (horizontalPager) {
			setCanScrollLeft(left);
			setCanScrollRight(right);
		}
	}, [horizontalPager]);

	const attachScroller = useCallback(
		(node: HTMLDivElement | null) => {
			scrollerRef.current = node;
			if (!node) return;
			syncScrollState();
			node.addEventListener("scroll", syncScrollState, { passive: true });
			window.addEventListener("resize", syncScrollState);
			const observer =
				typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncScrollState) : null;
			observer?.observe(node);
			return () => {
				node.removeEventListener("scroll", syncScrollState);
				window.removeEventListener("resize", syncScrollState);
				observer?.disconnect();
			};
		},
		[syncScrollState],
	);

	const scrollHorizontal = (dir: -1 | 1) => {
		const el = scrollerRef.current;
		if (!el) return;
		el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.72), behavior: "smooth" });
	};

	const headHeightClass = density === "compact" ? "h-[36px]" : "h-[38px]";
	const cellHeightClass = density === "compact" ? "h-[40px]" : "h-[52px]";

	const stickyStyleOf = (col: DataTableColumn<T>): CSSProperties | undefined => {
		const info = stickyOffsets.get(col.key);
		if (!info) return undefined;
		return info.side === "left" ? { left: `${info.px}px` } : { right: `${info.px}px` };
	};

	const isStickyEdge = (col: DataTableColumn<T>) =>
		(col.sticky === "left" && col.key === lastLeftStickyKey) ||
		(col.sticky === "right" && col.key === firstRightStickyKey);

	const totalPages = pagination
		? Math.max(1, Math.ceil(pagination.total / pagination.pageSize))
		: 1;
	const showPagination = Boolean(pagination && pagination.total > pagination.pageSize);
	const pageSizeOptions = pagination?.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS;

	return (
		<div ref={rootRef} data-slot="data-table" className={cn("lg-data-table w-full", className)}>
			<div className="relative">
				<ScrollArea
					orientation="both"
					className={cn("w-full", scrollClassName)}
					viewportRef={attachScroller}
					viewportProps={{ className: "!p-0" }}
					fadeTopOffset={density === "compact" ? 36 : 38}
				>
					<table
						className="w-full border-separate border-spacing-0 text-left text-[13.5px] text-foreground"
						style={{ minWidth: `${minTableWidth}px` }}
					>
						{caption && <caption className="sr-only">{caption}</caption>}
						<colgroup>
							{columns.map((col) => (
								<col
									key={col.key}
									style={col.width ? { width: col.width } : undefined}
								/>
							))}
						</colgroup>
						<thead>
							<tr>
								{columns.map((col) => {
									const align = col.align ?? "left";
									const sorted = sort?.key === col.key;
									const stickyEdge = isStickyEdge(col);
									return (
										<th
											key={col.key}
											scope="col"
											title={col.headerTitle}
											aria-sort={
												col.sortable
													? sorted
														? sort?.order === "asc"
															? "ascending"
															: "descending"
														: "none"
													: undefined
											}
											data-sticky={col.sticky}
											data-sticky-edge={stickyEdge ? "" : undefined}
											style={stickyStyleOf(col)}
											className={cn(
												"sticky top-0 z-[3] border-b border-[rgba(15,27,45,0.09)] bg-white px-3 text-[12.5px] font-normal whitespace-nowrap text-muted select-none",
												headHeightClass,
												col.sticky && "z-[4]",
												align === "right" && "text-right",
												align === "center" && "text-center",
												sorted && "font-medium text-brand",
												col.className,
												col.headerClassName,
											)}
										>
											{col.sortable && onSortChange ? (
												<button
													type="button"
													onClick={() =>
														onSortChange({
															key: col.key,
															order:
																sorted && sort?.order === "desc"
																	? "asc"
																	: "desc",
														})
													}
													className={cn(
														"group inline-flex h-6 items-center gap-1 rounded outline-none transition-colors hover:text-foreground focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
														align === "right" &&
															"ml-auto flex-row-reverse",
														sorted && "font-medium text-brand",
													)}
												>
													<span>{col.header}</span>
													{sorted ? (
														sort?.order === "asc" ? (
															<ArrowUp
																size={13}
																strokeWidth={2}
																aria-hidden="true"
																className="shrink-0"
															/>
														) : (
															<ArrowDown
																size={13}
																strokeWidth={2}
																aria-hidden="true"
																className="shrink-0"
															/>
														)
													) : (
														<ChevronsUpDown
															size={13}
															strokeWidth={1.75}
															aria-hidden="true"
															className="shrink-0 opacity-0 transition-opacity group-hover:opacity-55 group-focus-visible:opacity-55"
														/>
													)}
												</button>
											) : (
												col.header
											)}
										</th>
									);
								})}
							</tr>
						</thead>

						<tbody>
							{data.length === 0 ? (
								<tr>
									<td
										colSpan={columns.length}
										className="border-b border-[rgba(15,27,45,0.06)] py-12 text-center"
									>
										<p className="text-sm font-medium text-foreground">
											{emptyTitle}
										</p>
										{emptyDescription && (
											<p className="mt-1 text-xs text-muted">
												{emptyDescription}
											</p>
										)}
									</td>
								</tr>
							) : (
								data.map((row, rowIdx) => {
									const clickable = Boolean(onRowClick);
									return (
										<tr
											key={keyExtractor(row, rowIdx)}
											onClick={
												clickable ? () => onRowClick?.(row) : undefined
											}
											className={cn(
												"group/row transition-colors",
												clickable && "cursor-pointer",
												rowClassName?.(row),
											)}
										>
											{columns.map((col) => {
												const align = col.align ?? "left";
												const stickyEdge = isStickyEdge(col);
												const content = col.cell
													? col.cell(row, rowIdx)
													: col.accessorKey
														? String(row[col.accessorKey] ?? "")
														: null;
												return (
													<td
														key={col.key}
														data-sticky={col.sticky}
														data-sticky-edge={
															stickyEdge ? "" : undefined
														}
														style={stickyStyleOf(col)}
														className={cn(
															"border-b border-[rgba(15,27,45,0.06)] bg-white px-3 align-middle whitespace-nowrap transition-colors group-hover/row:bg-paper",
															cellHeightClass,
															col.sticky && "sticky z-[2]",
															align === "right" && "num text-right",
															align === "center" && "text-center",
															col.className,
															col.cellClassName,
														)}
													>
														{content}
													</td>
												);
											})}
										</tr>
									);
								})
							)}
						</tbody>

						{hasFooter && data.length > 0 && (
							<tfoot>
								<tr>
									{columns.map((col) => {
										const align = col.align ?? "left";
										const stickyEdge = isStickyEdge(col);
										return (
											<td
												key={col.key}
												data-sticky={col.sticky}
												data-sticky-edge={stickyEdge ? "" : undefined}
												style={stickyStyleOf(col)}
												className={cn(
													"h-[44px] bg-paper-2 px-3 align-middle font-semibold whitespace-nowrap text-foreground first:rounded-l-[10px] last:rounded-r-[10px]",
													col.sticky && "sticky z-[2]",
													align === "right" && "num text-right",
													align === "center" && "text-center",
													col.className,
													col.footerClassName,
												)}
											>
												{col.footer ?? null}
											</td>
										);
									})}
								</tr>
							</tfoot>
						)}
					</table>
				</ScrollArea>

				{horizontalPager && (
					<>
						<button
							type="button"
							aria-label="向左翻页"
							onClick={() => scrollHorizontal(-1)}
							className={cn(
								"absolute top-1/2 left-[168px] z-[7] flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-2 shadow-[0_4px_24px_rgb(0_0_0/0.12)] transition-opacity hover:bg-paper-2 hover:text-foreground",
								canScrollLeft ? "opacity-100" : "pointer-events-none opacity-0",
							)}
						>
							<ChevronLeft size={16} strokeWidth={2} />
						</button>
						<button
							type="button"
							aria-label="向右翻页"
							onClick={() => scrollHorizontal(1)}
							className={cn(
								"absolute top-1/2 right-2.5 z-[7] flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-2 shadow-[0_4px_24px_rgb(0_0_0/0.12)] transition-opacity hover:bg-paper-2 hover:text-foreground",
								canScrollRight ? "opacity-100" : "pointer-events-none opacity-0",
							)}
						>
							<ChevronRight size={16} strokeWidth={2} />
						</button>
					</>
				)}
			</div>

			{showPagination && pagination && (
				<div className="mt-3.5 flex flex-wrap items-center gap-2.5 text-[13px] text-muted">
					<span>
						共 <b className="num font-medium text-foreground">{pagination.total}</b> 条
						· 第 <span className="num">{pagination.page}</span>/
						<span className="num">{totalPages}</span> 页
					</span>
					{!pagination.hidePageSizeSelect && (
						<select
							aria-label="每页条数"
							value={pagination.pageSize}
							onChange={(e) => pagination.onChange(1, Number(e.target.value))}
							className="h-8 rounded-lg bg-paper-2 px-2.5 text-[12.5px] text-foreground outline-none transition-colors hover:bg-mist focus-visible:shadow-[inset_0_0_0_1.5px_var(--color-brand)]"
						>
							{pageSizeOptions.map((size) => (
								<option key={size} value={size}>
									{size} 条/页
								</option>
							))}
						</select>
					)}
					<nav aria-label="表格分页" className="ml-auto flex items-center gap-1">
						<button
							type="button"
							aria-label="上一页"
							disabled={pagination.page <= 1}
							onClick={() =>
								pagination.onChange(pagination.page - 1, pagination.pageSize)
							}
							className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-paper-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
						>
							<ChevronLeft size={16} strokeWidth={1.75} />
						</button>
						{buildPageList(pagination.page, totalPages).map((entry, idx) =>
							entry === "ellipsis" ? (
								<span
									key={`ellipsis-${idx}`}
									className="inline-flex size-8 items-center justify-center text-xs text-muted"
								>
									…
								</span>
							) : (
								<button
									key={entry}
									type="button"
									aria-current={entry === pagination.page ? "page" : undefined}
									onClick={() => pagination.onChange(entry, pagination.pageSize)}
									className={cn(
										"num inline-flex size-8 items-center justify-center rounded-full text-[13px] transition-colors outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
										entry === pagination.page
											? "bg-brand-soft font-semibold text-brand-deep"
											: "text-ink-2 hover:bg-paper-2 hover:text-foreground",
									)}
								>
									{entry}
								</button>
							),
						)}
						<button
							type="button"
							aria-label="下一页"
							disabled={pagination.page >= totalPages}
							onClick={() =>
								pagination.onChange(pagination.page + 1, pagination.pageSize)
							}
							className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-paper-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
						>
							<ChevronRight size={16} strokeWidth={1.75} />
						</button>
					</nav>
				</div>
			)}
		</div>
	);
}
