import type { ReactNode } from "react";

/** 列定义（移植自 violet @violet/ui DataTableColumn，扩展 footer 合计行与 headerLabel）。 */
export interface DataTableColumn<T> {
	/** 列唯一标识，同时用作 React key、排序引用与固定列偏移引用 */
	key: string;
	/** 表头内容 */
	header: ReactNode;
	/** 当 header 为复杂 ReactNode（如图例）时，供「显示列」菜单展示的纯文本名 */
	headerLabel?: string;
	/** 表头原生 title 说明 */
	headerTitle?: string;
	/** 提供后可省略 cell，直接渲染 row[accessorKey] */
	accessorKey?: keyof T;
	/** 自定义单元格渲染，优先级高于 accessorKey */
	cell?: (row: T) => ReactNode;
	/** 合计行单元格内容；至少一列提供时渲染 tfoot */
	footer?: ReactNode;
	/** 文本对齐，默认 left；right 的列数字等宽（tabular-nums） */
	align?: "left" | "center" | "right";
	/** 列宽，如 "120px"；固定列建议 px 以精确累加偏移 */
	width?: string;
	/** 按行内容最大宽度撑开列（width 作最小宽度）；右固定列默认开启，可显式关闭 */
	fitContent?: boolean;
	/** 固定列，left/right 分别贴边，同侧多列按宽度累加 */
	sticky?: "left" | "right";
	/** 开启后表头可点击触发 onSortChange */
	sortable?: boolean;
	/** 是否允许在「显示列」菜单隐藏，默认 true */
	hideable?: boolean;
	/** 是否允许拖拽调整列宽，默认跟随组件 resizable */
	resizable?: boolean;
	/** 单元格内容超长时省略号截断，悬停且被截断时 tooltip 显示全文 */
	ellipsis?: boolean;
	/** 悬停单元格时显示的 tooltip */
	tooltip?: (row: T) => string;
	/** 附加到 th 与 td 的类名 */
	className?: string;
	/** 仅附加到 th 的类名 */
	headerClassName?: string;
	/** 仅附加到 td 的类名 */
	cellClassName?: string;
	/** 仅附加到 tfoot td 的类名 */
	footerClassName?: string;
	/** 该列单元格点击不触发行点击回调 */
	stopClickPropagation?: boolean;
}

/** 排序态，由调用方受控。 */
export interface DataTableSort {
	key: string;
	order: "asc" | "desc";
}

/** 分页配置（服务端与客户端分页共用）。 */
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
	keyExtractor: (row: T) => string;
	pagination?: DataTablePagination;
	sort?: DataTableSort | null;
	onSortChange?: (sort: DataTableSort) => void;
	loading?: boolean;
	error?: Error | null;
	onRetry?: () => void;
	selectable?: boolean;
	selectedIds?: Set<string>;
	onSelectionChange?: (ids: Set<string>) => void;
	bulkActions?: ReactNode;
	onSelectAll?: () => void;
	totalSelectable?: number;
	expandable?: boolean;
	expandedRowFixed?: boolean;
	expandedRowKeys?: Set<string>;
	onExpandedChange?: (keys: Set<string>) => void;
	renderExpandedRow?: (row: T) => ReactNode;
	onRowClick?: (row: T) => void;
	rowClassName?: (row: T) => string | undefined;
	resizable?: boolean;
	columnMinWidth?: number;
	toolbar?: ReactNode;
	/** 列显隐与列宽 localStorage 键前缀；传入后在表头左上角出现「显示列」菜单按钮 */
	storageKey?: string;
	filtered?: boolean;
	density?: "comfortable" | "compact";
	caption?: string;
	emptyTitle?: string;
	emptyDescription?: string;
	emptyAction?: ReactNode;
	filteredTitle?: string;
	filteredDescription?: string;
	filteredAction?: ReactNode;
	errorTitle?: string;
	/** 横向溢出时是否展示悬浮左右翻页圆钮 */
	horizontalPager?: boolean;
	className?: string;
}

export const SELECT_COLUMN_KEY = "__select";
export const EXPAND_COLUMN_KEY = "__expand";
export const COLUMNS_CONTROL_KEY = "__columns_control";

export const isGutterKey = (key: string): boolean =>
	key === SELECT_COLUMN_KEY || key === EXPAND_COLUMN_KEY || key === COLUMNS_CONTROL_KEY;

export const isFitContent = <T>(col: DataTableColumn<T>): boolean =>
	col.fitContent ?? col.sticky === "right";
