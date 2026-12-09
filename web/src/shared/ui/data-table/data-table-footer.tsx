import { AppSelect } from "@shared/ui/AppSelect";
import { Pagination } from "./pagination";

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

interface DataTableFooterProps {
	page: number;
	pageSize: number;
	total: number;
	onChange: (page: number, pageSize: number) => void;
	pageSizeOptions?: number[];
	hidePageSizeSelect?: boolean;
}

/** 分页栏（移植自 violet DataTableFooter）：左侧「共 N 条 · 第 p/P 页」与每页条数，右侧页码。 */
export function DataTableFooter({
	page,
	pageSize,
	total,
	onChange,
	pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
	hidePageSizeSelect = false,
}: DataTableFooterProps) {
	const totalPages = Math.max(1, Math.ceil(total / pageSize));

	return (
		<div className="v-data-table__footer">
			<span className="v-data-table__total">
				共 <b className="v-table__num">{total}</b> 条 · 第{" "}
				<span className="v-table__num">{page}</span>/
				<span className="v-table__num">{totalPages}</span> 页
			</span>
			{hidePageSizeSelect ? null : (
				<AppSelect
					ariaLabel="每页条数"
					fullWidth={false}
					className="v-data-table__page-size"
					value={String(pageSize)}
					onChange={(val) => onChange(1, Number(val))}
					options={pageSizeOptions.map((size) => ({
						value: String(size),
						label: `${size} 条/页`,
					}))}
				/>
			)}
			<div className="v-data-table__pager">
				<Pagination
					page={page}
					totalPages={totalPages}
					onPageChange={(next) => onChange(next, pageSize)}
				/>
			</div>
		</div>
	);
}
