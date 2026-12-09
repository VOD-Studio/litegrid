import { useMemo, useState } from "react";
import type { DataTablePagination } from "./data-table-types";

export const DEFAULT_PAGE_SIZE = 20;

/**
 * 客户端全量列表分页 Hook（移植自 violet useClientPagination）：
 * 对内存数组切片并生成 DataTablePagination；数据缩减时当前页自动收敛到末页。
 */
export function useClientPagination<T>(data: T[], initialPageSize = DEFAULT_PAGE_SIZE) {
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(initialPageSize);

	const totalPages = Math.max(1, Math.ceil(data.length / pageSize));
	const safePage = Math.min(page, totalPages);

	const pagedData = useMemo(
		() => data.slice((safePage - 1) * pageSize, safePage * pageSize),
		[data, safePage, pageSize],
	);

	const pagination = useMemo<DataTablePagination>(
		() => ({
			page: safePage,
			pageSize,
			total: data.length,
			onChange: (p, size) => {
				if (size !== pageSize) {
					setPageSize(size);
					setPage(1);
				} else {
					setPage(p);
				}
			},
		}),
		[safePage, pageSize, data.length],
	);

	return { pagedData, pagination, resetPage: () => setPage(1) };
}
