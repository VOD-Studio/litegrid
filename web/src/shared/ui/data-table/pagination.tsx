import { cn } from "@shared/lib/cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ComponentProps } from "react";

type PageItem = number | { ellipsis: "left" | "right" };
const SIBLING_COUNT = 1;

export interface PaginationProps extends Omit<ComponentProps<"nav">, "children" | "onChange"> {
	page: number;
	totalPages: number;
	onPageChange: (page: number) => void;
}

function buildPageRange(current: number, total: number): PageItem[] {
	const range: PageItem[] = [1];
	const left = Math.max(2, current - SIBLING_COUNT);
	const right = Math.min(total - 1, current + SIBLING_COUNT);

	if (left > 2) range.push({ ellipsis: "left" });
	for (let p = left; p <= right; p++) range.push(p);
	if (right < total - 1) range.push({ ellipsis: "right" });
	range.push(total);

	return range;
}

/** 数字分页（移植自 violet @violet/ui Pagination）。 */
export function Pagination({
	page,
	totalPages,
	onPageChange,
	className,
	"aria-label": ariaLabel = "分页",
	...props
}: PaginationProps) {
	if (totalPages <= 1) return null;

	const atFirst = page <= 1;
	const atLast = page >= totalPages;

	return (
		<nav
			data-slot="pagination"
			aria-label={ariaLabel}
			className={cn("v-pagination", className)}
			{...props}
		>
			<button
				type="button"
				className="v-pagination__step"
				aria-label="上一页"
				aria-disabled={atFirst || undefined}
				onClick={() => {
					if (!atFirst) onPageChange(page - 1);
				}}
			>
				<ChevronLeft strokeWidth={1.75} aria-hidden="true" focusable="false" />
			</button>

			{buildPageRange(page, totalPages).map((item) => {
				if (typeof item !== "number") {
					return (
						<span
							key={item.ellipsis}
							className="v-pagination__ellipsis"
							data-ellipsis=""
							aria-hidden="true"
						>
							…
						</span>
					);
				}
				return (
					<button
						key={item}
						type="button"
						className="v-pagination__page"
						aria-label={`第 ${item} 页`}
						aria-current={item === page ? "page" : undefined}
						onClick={() => onPageChange(item)}
					>
						{item}
					</button>
				);
			})}

			<button
				type="button"
				className="v-pagination__step"
				aria-label="下一页"
				aria-disabled={atLast || undefined}
				onClick={() => {
					if (!atLast) onPageChange(page + 1);
				}}
			>
				<ChevronRight strokeWidth={1.75} aria-hidden="true" focusable="false" />
			</button>
		</nav>
	);
}
