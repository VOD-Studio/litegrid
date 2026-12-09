import { cn } from "@shared/lib/cn";
import { LIST_HIGHLIGHT_ITEM, useListHighlight } from "@shared/ui/ListHighlight";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Check, Columns3 } from "lucide-react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";
import type { DataTableColumn } from "./data-table-types";

interface ColumnMenuProps<T> {
	columns: DataTableColumn<T>[];
	hiddenKeys: Set<string>;
	onToggle: (key: string) => void;
	canReset: boolean;
	onReset: () => void;
}

function labelOf<T>(column: DataTableColumn<T>): string {
	if (column.headerLabel) return column.headerLabel;
	if (typeof column.header === "string" || typeof column.header === "number") {
		return String(column.header);
	}
	return column.key;
}

/** 表头左上角的「显示列」按钮与菜单（移植自 violet ColumnMenu）；显隐与列宽记在这台设备上。 */
export function ColumnMenu<T>({
	columns,
	hiddenKeys,
	onToggle,
	canReset,
	onReset,
}: ColumnMenuProps<T>) {
	const hlRef = useListHighlight<HTMLDivElement>();

	return (
		<DialogTrigger>
			<AriaButton className="v-table__icon-button" aria-label="显示列">
				<Columns3 size={15} strokeWidth={1.75} aria-hidden="true" />
			</AriaButton>
			<Popover placement="bottom start" offset={6} className="lg-popover w-[200px]">
				<Dialog aria-label="显示列" className="outline-none">
					<div className="px-2.5 py-1.5 text-[11.5px] font-medium text-muted">显示列</div>
					<ScrollArea
						className="max-h-[280px]"
						viewportRef={hlRef}
						viewportProps={{ className: "lg-hl p-0 [--hl-radius:8px]" }}
						aria-label="显示列列表"
					>
						{columns.map((column) => {
							const checked = !hiddenKeys.has(column.key);
							return (
								<button
									key={column.key}
									type="button"
									role="menuitemcheckbox"
									aria-checked={checked}
									onClick={() => onToggle(column.key)}
									{...LIST_HIGHLIGHT_ITEM}
									className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] text-ink-2 outline-none hover:text-foreground focus-visible:shadow-[inset_0_0_0_1.5px_var(--focus)]"
								>
									<span
										className={cn(
											"flex size-4 shrink-0 items-center justify-center rounded-[5px] transition-colors",
											checked
												? "bg-brand text-white"
												: "bg-white shadow-[inset_0_0_0_1.5px_#b8c0cc]",
										)}
									>
										{checked && <Check size={10} strokeWidth={3.2} />}
									</span>
									<span className="truncate">{labelOf(column)}</span>
								</button>
							);
						})}
					</ScrollArea>
					{canReset && (
						<div className="mt-1 border-t border-border/70 pt-1">
							<button
								type="button"
								onClick={onReset}
								className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-[13px] text-ink-2 transition-colors hover:bg-paper-2 hover:text-foreground"
							>
								重置列
							</button>
						</div>
					)}
					<div className="px-2.5 pt-1.5 pb-1 text-[11px] text-muted">记在这台设备上</div>
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}
