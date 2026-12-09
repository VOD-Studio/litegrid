import { cn } from "@shared/lib/cn";
import type * as React from "react";

/**
 * 静态表格原语（移植自 violet @violet/ui Table）：
 * 外层横向滚动容器与 .v-table* 语义类，DataTable 与之共用同一份外观。
 */
function Table({ className, ...props }: React.ComponentProps<"table">) {
	return (
		<div data-slot="table-container" className="v-table__container">
			<table data-slot="table" className={cn("v-table", className)} {...props} />
		</div>
	);
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
	return (
		<thead data-slot="table-header" className={cn("v-table__header", className)} {...props} />
	);
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
	return <tbody data-slot="table-body" className={cn("v-table__body", className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
	return (
		<tfoot data-slot="table-footer" className={cn("v-table__footer", className)} {...props} />
	);
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
	return <tr data-slot="table-row" className={cn("v-table__row", className)} {...props} />;
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
	return <th data-slot="table-head" className={cn("v-table__head", className)} {...props} />;
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
	return <td data-slot="table-cell" className={cn("v-table__cell", className)} {...props} />;
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
	return (
		<caption
			data-slot="table-caption"
			className={cn("v-table__caption", className)}
			{...props}
		/>
	);
}

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow };
