import { Button } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { DataTableBody } from "./data-table-body";
import { DataTableFooter } from "./data-table-footer";
import { DataTableHeader } from "./data-table-header";
import type { DataTableColumn, DataTableProps } from "./data-table-types";
import {
	COLUMNS_CONTROL_KEY,
	EXPAND_COLUMN_KEY,
	isFitContent,
	isGutterKey,
	SELECT_COLUMN_KEY,
} from "./data-table-types";
import { computeStickyOffsets, stickyProps } from "./sticky-utils";
import { TableCell, TableFooter, TableRow } from "./table";

type DataTableStyle = CSSProperties & {
	"--v-table-lead"?: string;
};

const DEFAULT_COLUMN_MIN_WIDTH = 80;
const FALLBACK_COLUMN_WIDTH = 120;
const EXPAND_COLUMN_WIDTH = 32;
const CONTROL_COLUMN_WIDTH = 32;
const SELECT_COLUMN_WIDTH = 36;

function readJson<V>(key: string | undefined, fallback: V): V {
	if (!key || typeof localStorage === "undefined") return fallback;
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as V) : fallback;
	} catch {
		return fallback;
	}
}

function writeJson(key: string | undefined, value: unknown) {
	if (!key || typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// 写入失败（隐私模式、配额）不影响表格功能
	}
}

const injectedColumn = <T,>(key: string, width: number): DataTableColumn<T> => ({
	key,
	header: null,
	sticky: "left",
	width: `${width}px`,
	hideable: false,
	sortable: false,
	align: "center",
});

/**
 * 后台通用数据表格（移植自 violet @violet/ui DataTable）：
 * 不套卡片，内置排序、跨页勾选与批量栏、行展开、列显隐与列宽拖拽持久化、
 * fitContent 自动测宽、固定列吸边渐隐、分页与合计行，以及加载/出错/空/筛选为空状态。
 */
export function DataTable<T>({
	columns,
	data,
	keyExtractor,
	pagination,
	sort,
	onSortChange,
	loading,
	error,
	onRetry,
	selectable = false,
	selectedIds,
	onSelectionChange,
	bulkActions,
	onSelectAll,
	totalSelectable,
	expandable = false,
	expandedRowFixed = false,
	expandedRowKeys,
	onExpandedChange,
	renderExpandedRow,
	onRowClick,
	rowClassName,
	resizable = false,
	columnMinWidth = DEFAULT_COLUMN_MIN_WIDTH,
	toolbar,
	storageKey,
	filtered = false,
	density = "comfortable",
	caption,
	emptyTitle,
	emptyDescription,
	emptyAction,
	filteredTitle,
	filteredDescription,
	filteredAction,
	errorTitle,
	horizontalPager = false,
	className,
}: DataTableProps<T>) {
	const rootRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const tableRef = useRef<HTMLTableElement>(null);
	const [canScrollLeft, setCanScrollLeft] = useState(false);
	const [canScrollRight, setCanScrollRight] = useState(false);

	const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(
		() => new Set(readJson<string[]>(storageKey, [])),
	);
	useEffect(() => writeJson(storageKey, [...hiddenKeys]), [hiddenKeys, storageKey]);

	const toggleColumn = (key: string) => {
		setHiddenKeys((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	};

	const widthStorageKey = storageKey ? `${storageKey}-widths-v2` : undefined;
	const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() =>
		readJson<Record<string, number>>(widthStorageKey, {}),
	);
	useEffect(() => writeJson(widthStorageKey, columnWidths), [columnWidths, widthStorageKey]);

	const resetColumns = () => {
		setHiddenKeys(new Set());
		setColumnWidths({});
		if (widthStorageKey && typeof localStorage !== "undefined") {
			try {
				localStorage.removeItem(widthStorageKey);
			} catch {
				// 同 writeJson
			}
		}
	};

	const [internalSelected, setInternalSelected] = useState<Set<string>>(() => new Set());
	const selected = selectedIds ?? internalSelected;
	const setSelected = (next: Set<string>) => {
		setInternalSelected(next);
		onSelectionChange?.(next);
	};

	const pageIds = useMemo(() => data.map(keyExtractor), [data, keyExtractor]);
	const selectedOnPage = pageIds.filter((id) => selected.has(id)).length;
	const allSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;
	const someSelected = selectedOnPage > 0 && !allSelected;

	const toggleSelectAll = () => {
		const next = new Set(selected);
		for (const id of pageIds) {
			if (allSelected || someSelected) next.delete(id);
			else next.add(id);
		}
		setSelected(next);
	};

	const toggleRow = (id: string) => {
		const next = new Set(selected);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setSelected(next);
	};

	const clearSelection = () => {
		setSelected(new Set());
		rootRef.current?.querySelector<HTMLElement>("[data-select-all]")?.focus();
	};

	const [internalExpanded, setInternalExpanded] = useState<Set<string>>(() => new Set());
	const expanded = expandedRowKeys ?? internalExpanded;
	const toggleExpand = (id: string) => {
		const next = new Set(expanded);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setInternalExpanded(next);
		onExpandedChange?.(next);
	};

	const hideableColumns = useMemo(() => columns.filter((c) => c.hideable !== false), [columns]);
	const showColumnControl = Boolean(storageKey) && hideableColumns.length > 0;

	const visibleColumns = useMemo<DataTableColumn<T>[]>(() => {
		const injected: DataTableColumn<T>[] = [];
		if (expandable) {
			injected.push(injectedColumn(EXPAND_COLUMN_KEY, EXPAND_COLUMN_WIDTH));
		} else if (showColumnControl) {
			injected.push(injectedColumn(COLUMNS_CONTROL_KEY, CONTROL_COLUMN_WIDTH));
		}
		if (selectable) injected.push(injectedColumn(SELECT_COLUMN_KEY, SELECT_COLUMN_WIDTH));
		return [...injected, ...columns.filter((c) => !hiddenKeys.has(c.key))];
	}, [columns, hiddenKeys, expandable, selectable, showColumnControl]);

	const [fitContentWidths, setFitContentWidths] = useState<Record<string, number>>({});
	useLayoutEffect(() => {
		if (loading || error || data.length === 0 || !visibleColumns.some(isFitContent)) {
			setFitContentWidths((prev) => (Object.keys(prev).length === 0 ? prev : {}));
			return;
		}
		const widths: Record<string, number> = {};
		for (const element of tableRef.current?.querySelectorAll<HTMLElement>(
			"[data-fit-content]",
		) ?? []) {
			const key = element.dataset.fitContent;
			const cell = element.closest("td");
			if (!key || !cell) continue;
			const style = getComputedStyle(cell);
			const width =
				Math.ceil(element.getBoundingClientRect().width) +
				Number.parseFloat(style.paddingLeft) +
				Number.parseFloat(style.paddingRight);
			widths[key] = Math.max(widths[key] ?? 0, width);
		}
		setFitContentWidths((prev) =>
			Object.keys(prev).length === Object.keys(widths).length &&
			Object.entries(widths).every(([key, width]) => prev[key] === width)
				? prev
				: widths,
		);
	}, [data, visibleColumns, loading, error]);

	const userWidths = useMemo(() => {
		const result: Record<string, number> = {};
		for (const col of visibleColumns) {
			const width = columnWidths[col.key];
			if (width != null && !isGutterKey(col.key) && col.sticky !== "right") {
				result[col.key] = width;
			}
		}
		return result;
	}, [visibleColumns, columnWidths]);

	// 伸缩列：优先选首个未声明固定宽度且未被手动拖过的非固定数据列，否则退到首个未拖过的数据列
	const flexKey = useMemo(() => {
		const candidates = visibleColumns.filter(
			(col) => !isGutterKey(col.key) && !col.sticky && !isFitContent(col),
		);
		return (
			candidates.find((col) => !col.width && userWidths[col.key] == null) ??
			candidates.find((col) => userWidths[col.key] == null) ??
			candidates.at(-1)
		)?.key;
	}, [visibleColumns, userWidths]);

	const columnWidthMap = useMemo(() => {
		const map = new Map<string, number>();
		for (const col of visibleColumns) {
			const matched = col.width?.match(/^(\d+(?:\.\d+)?)px$/);
			map.set(
				col.key,
				Math.max(
					userWidths[col.key] ?? (matched ? Number(matched[1]) : 0),
					isFitContent(col) ? (fitContentWidths[col.key] ?? 0) : 0,
				),
			);
		}
		return map;
	}, [visibleColumns, userWidths, fitContentWidths]);

	const colgroupWidths = useMemo(() => {
		const map = new Map<string, string>();
		for (const col of visibleColumns) {
			if (col.key === flexKey) continue;
			if (
				userWidths[col.key] != null ||
				(isFitContent(col) && fitContentWidths[col.key] != null)
			) {
				map.set(col.key, `${columnWidthMap.get(col.key)}px`);
			} else if (col.width) {
				map.set(col.key, col.width);
			}
		}
		return map;
	}, [visibleColumns, userWidths, fitContentWidths, columnWidthMap, flexKey]);

	const offsets = useMemo(
		() => computeStickyOffsets(visibleColumns, columnWidthMap),
		[visibleColumns, columnWidthMap],
	);

	const minTableWidth = useMemo(
		() =>
			visibleColumns.reduce(
				(sum, col) => sum + (columnWidthMap.get(col.key) || FALLBACK_COLUMN_WIDTH),
				0,
			),
		[visibleColumns, columnWidthMap],
	);

	const leadWidth = visibleColumns
		.filter((col) => isGutterKey(col.key))
		.reduce((sum, col) => sum + (columnWidthMap.get(col.key) ?? 0), 0);

	const leftStickyWidth = useMemo(
		() =>
			visibleColumns
				.filter((col) => col.sticky === "left")
				.reduce((sum, col) => sum + (columnWidthMap.get(col.key) ?? 0), 0),
		[visibleColumns, columnWidthMap],
	);

	const syncScrollState = useCallback(() => {
		const root = rootRef.current;
		const scroller = scrollRef.current;
		if (!root || !scroller) return;
		const { scrollLeft, scrollWidth, clientWidth } = scroller;
		const left = scrollLeft > 1;
		const right = scrollLeft < scrollWidth - clientWidth - 1;
		root.toggleAttribute("data-scrolled-start", left);
		root.toggleAttribute("data-scrolled-end", right);
		root.style.setProperty("--v-table-viewport", `${clientWidth}px`);
		if (horizontalPager) {
			setCanScrollLeft(left);
			setCanScrollRight(right);
		}
	}, [horizontalPager]);

	const connectScroller = useCallback(
		(scroller: HTMLDivElement | null) => {
			scrollRef.current = scroller;
			if (!scroller) return;
			syncScrollState();
			scroller.addEventListener("scroll", syncScrollState, { passive: true });
			window.addEventListener("resize", syncScrollState);
			const observer =
				typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncScrollState) : null;
			observer?.observe(scroller);
			if (tableRef.current) observer?.observe(tableRef.current);
			return () => {
				scroller.removeEventListener("scroll", syncScrollState);
				window.removeEventListener("resize", syncScrollState);
				observer?.disconnect();
				if (scrollRef.current === scroller) scrollRef.current = null;
			};
		},
		[syncScrollState],
	);

	const resizeColumn = (key: string, width: number) => {
		setColumnWidths((prev) => ({ ...prev, [key]: width }));
	};

	const scrollHorizontal = (dir: -1 | 1) => {
		const el = scrollRef.current;
		if (!el) return;
		el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.72), behavior: "smooth" });
	};

	const hasFooter = useMemo(
		() => visibleColumns.some((col) => col.footer !== undefined),
		[visibleColumns],
	);
	const selectableTotal = totalSelectable ?? pagination?.total;
	const canSelectAll =
		onSelectAll != null &&
		allSelected &&
		selectableTotal != null &&
		selected.size < selectableTotal;
	const bulkOpen = selected.size > 0;
	const showBulkBar = selectable && bulkActions != null;
	const offPage = selected.size - selectedOnPage;
	const tableStyle: DataTableStyle = { "--v-table-lead": `${leadWidth}px` };

	return (
		<div
			ref={rootRef}
			data-slot="data-table"
			data-density={density}
			className={cn("v-data-table", className)}
			style={tableStyle}
		>
			{toolbar ? <div className="v-data-table__toolbar">{toolbar}</div> : null}

			<div className="v-data-table__frame">
				<ScrollArea
					viewportRef={connectScroller}
					className="v-data-table__scroller"
					orientation="both"
					viewportProps={{
						role: "region",
						tabIndex: 0,
						"aria-label": caption ?? "数据表格",
						className: "!p-0 outline-none",
					}}
					fadeTopOffset={density === "compact" ? 36 : 38}
				>
					<table
						ref={tableRef}
						data-slot="table"
						className="v-table"
						aria-busy={loading ? true : undefined}
						style={{ minWidth: `${minTableWidth}px` }}
					>
						{caption ? <caption className="v-table__sr">{caption}</caption> : null}
						<colgroup>
							{visibleColumns.map((col) => {
								const width = colgroupWidths.get(col.key);
								return <col key={col.key} style={width ? { width } : undefined} />;
							})}
						</colgroup>
						<DataTableHeader
							columns={visibleColumns}
							offsets={offsets}
							sort={sort}
							onSortChange={onSortChange}
							allSelected={allSelected}
							someSelected={someSelected}
							onToggleSelectAll={toggleSelectAll}
							resizable={resizable}
							columnMinWidth={columnMinWidth}
							onResizeColumn={resizeColumn}
							columnControl={
								showColumnControl
									? {
											columns: hideableColumns,
											hiddenKeys,
											onToggle: toggleColumn,
											canReset:
												hiddenKeys.size > 0 ||
												Object.keys(userWidths).length > 0,
											onReset: resetColumns,
										}
									: undefined
							}
						/>
						<DataTableBody
							columns={visibleColumns}
							data={data}
							keyExtractor={keyExtractor}
							offsets={offsets}
							loading={loading}
							error={error}
							onRetry={onRetry}
							filtered={filtered}
							errorTitle={errorTitle}
							emptyTitle={emptyTitle}
							emptyDescription={emptyDescription}
							emptyAction={emptyAction}
							filteredTitle={filteredTitle}
							filteredDescription={filteredDescription}
							filteredAction={filteredAction}
							selectable={selectable}
							selectedIds={selected}
							onToggleRow={toggleRow}
							expandable={expandable}
							expandedRowFixed={expandedRowFixed}
							expandedRowKeys={expanded}
							onToggleExpand={toggleExpand}
							renderExpandedRow={renderExpandedRow}
							onRowClick={onRowClick}
							rowClassName={rowClassName}
							pageBaseIndex={
								pagination ? (pagination.page - 1) * pagination.pageSize : 0
							}
						/>
						{hasFooter && !loading && !error && data.length > 0 ? (
							<TableFooter>
								<TableRow>
									{visibleColumns.map((col) => {
										const sticky = stickyProps(offsets.get(col.key));
										return (
											<TableCell
												key={col.key}
												data-gutter={isGutterKey(col.key) ? "" : undefined}
												data-align={col.align ?? "left"}
												className={cn(col.className, col.footerClassName)}
												{...sticky}
											>
												{col.footer !== undefined ? (
													<div className="v-table__cell-content">
														{col.footer}
													</div>
												) : null}
											</TableCell>
										);
									})}
								</TableRow>
							</TableFooter>
						) : null}
					</table>
				</ScrollArea>

				{horizontalPager ? (
					<>
						<button
							type="button"
							aria-label="向左翻页"
							data-visible={canScrollLeft ? "true" : "false"}
							style={{ left: `${Math.max(10, leftStickyWidth + 8)}px` }}
							onClick={() => scrollHorizontal(-1)}
							className="v-data-table__hpage"
						>
							<ChevronLeft size={16} strokeWidth={2} />
						</button>
						<button
							type="button"
							aria-label="向右翻页"
							data-visible={canScrollRight ? "true" : "false"}
							style={{ right: "10px" }}
							onClick={() => scrollHorizontal(1)}
							className="v-data-table__hpage"
						>
							<ChevronRight size={16} strokeWidth={2} />
						</button>
					</>
				) : null}

				{showBulkBar ? (
					<div
						className="v-data-table__bulk"
						role="toolbar"
						aria-label="批量操作"
						data-open={bulkOpen ? "" : undefined}
						aria-hidden={bulkOpen ? undefined : true}
						inert={!bulkOpen}
					>
						<span className="v-data-table__bulk-count" aria-live="polite">
							已选 <b className="v-table__num">{selected.size}</b> 项
							{offPage > 0 ? (
								<>
									，其中 <span className="v-table__num">{offPage}</span>{" "}
									项不在本页
								</>
							) : null}
						</span>
						{canSelectAll ? (
							<Button size="sm" variant="ghost" onPress={onSelectAll}>
								选中全部 <span className="v-table__num">{selectableTotal}</span> 项
							</Button>
						) : null}
						<i className="v-data-table__bulk-divider" aria-hidden="true" />
						{bulkActions}
						<span className="v-data-table__bulk-spacer" />
						<Button size="sm" variant="ghost" onPress={clearSelection}>
							取消选择
						</Button>
					</div>
				) : null}
			</div>

			{pagination && pagination.total > 0 ? (
				<DataTableFooter
					page={pagination.page}
					pageSize={pagination.pageSize}
					total={pagination.total}
					onChange={pagination.onChange}
					pageSizeOptions={pagination.pageSizeOptions}
					hidePageSizeSelect={pagination.hidePageSizeSelect}
				/>
			) : null}
		</div>
	);
}
