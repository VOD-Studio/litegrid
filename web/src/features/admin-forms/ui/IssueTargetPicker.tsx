import type { AssigneeDTO } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";

/** 一条问题发给谁：所有责任人 / 指定的几个人 / 先不指派（进待认领） */
export type IssueTarget =
	| { kind: "all" }
	| { kind: "unassigned" }
	| { kind: "some"; ids: string[] };

/** 这条问题会生成几份（每位收到的人各一份；待认领算一份） */
export function copiesOf(target: IssueTarget, assigneeCount: number) {
	if (target.kind === "all") return assigneeCount;
	if (target.kind === "unassigned") return 1;
	return target.ids.length;
}

export function targetLabel(target: IssueTarget, assignees: AssigneeDTO[]) {
	if (target.kind === "all") return "所有责任人";
	if (target.kind === "unassigned") return "先不指派";
	const names = assignees.filter((a) => target.ids.includes(a.id)).map((a) => a.name);
	if (!names.length) return "选择责任人";
	return names.length === 1 ? names[0] : `${names[0]} 等 ${names.length} 人`;
}

/** 「发给谁」选择器：所有人 / 先不指派为单选（选后收起），具体某几个人为多选 */
export function IssueTargetPicker({
	value,
	onChange,
	assignees,
	label,
	fixedWidth = false,
}: {
	value: IssueTarget;
	onChange: (t: IssueTarget) => void;
	assignees: AssigneeDTO[];
	label: string;
	fixedWidth?: boolean;
}) {
	const [q, setQ] = useState("");
	const ids = value.kind === "some" ? value.ids : [];
	const list = assignees.filter((a) => !q.trim() || `${a.name}${a.label}`.includes(q.trim()));
	const radio = (on: boolean) =>
		cn(
			"ml-auto size-4 shrink-0 rounded-full transition-shadow",
			on
				? "shadow-[inset_0_0_0_5px_var(--color-brand)]"
				: "shadow-[inset_0_0_0_1.5px_#b8c0cc]",
		);
	const row =
		"flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px] text-ink-2 hover:bg-paper-2";
	return (
		<DialogTrigger>
			<AriaButton
				aria-label={label}
				className={cn(
					"inline-flex h-[30px] items-center justify-between gap-1.5 rounded-full bg-paper-2 pr-2 pl-2.5 text-[13px] font-medium whitespace-nowrap outline-none transition-colors hover:bg-mist data-[pressed]:bg-white data-[pressed]:shadow-[inset_0_0_0_1.5px_var(--focus)]",
					value.kind === "unassigned" ? "text-muted" : "text-ink-2",
					fixedWidth ? "w-[150px]" : "max-w-[200px]",
				)}
			>
				<span className="truncate">{targetLabel(value, assignees)}</span>
				<ChevronDown className="size-3 shrink-0" />
			</AriaButton>
			<Popover placement="bottom end" offset={6} className="lg-popover w-[280px]">
				<Dialog aria-label={label} className="outline-none">
					{({ close }) => (
						<>
							<input
								value={q}
								onChange={(e) => setQ(e.target.value)}
								placeholder="搜索姓名"
								aria-label="搜索姓名"
								className="mb-1 h-9 w-full rounded-[9px] bg-paper-2 px-2.5 text-[13.5px] outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
							/>
							<button
								type="button"
								className={row}
								onClick={() => {
									onChange({ kind: "all" });
									close();
								}}
							>
								所有责任人
								<span className="num text-[12.5px] text-muted">
									{assignees.length} 人
								</span>
								<span className={radio(value.kind === "all")} />
							</button>
							<button
								type="button"
								className={row}
								onClick={() => {
									onChange({ kind: "unassigned" });
									close();
								}}
							>
								先不指派，进待认领
								<span className={radio(value.kind === "unassigned")} />
							</button>
							<div className="mx-1.5 my-1 h-px bg-mist" />
							<ScrollArea
								className="max-h-[220px]"
								viewportClassName="p-0"
								aria-label="选择责任人"
							>
								{list.map((a) => {
									const on = ids.includes(a.id);
									return (
										<button
											key={a.id}
											type="button"
											className={row}
											aria-pressed={on}
											onClick={() =>
												onChange({
													kind: "some",
													ids: on
														? ids.filter((x) => x !== a.id)
														: [...ids, a.id],
												})
											}
										>
											<span className="font-num flex size-6 shrink-0 items-center justify-center rounded-full bg-mist text-[11px] font-semibold">
												{a.name.slice(0, 1)}
											</span>
											{a.name}
											<span className="truncate text-xs text-muted">
												{a.label}
											</span>
											<span
												className={cn(
													"ml-auto flex size-[18px] shrink-0 items-center justify-center rounded-md text-white",
													on
														? "bg-brand"
														: "shadow-[inset_0_0_0_1.5px_#b8c0cc]",
												)}
											>
												{on && (
													<Check className="size-3" strokeWidth={3.5} />
												)}
											</span>
										</button>
									);
								})}
								{list.length === 0 && (
									<div className="px-2 py-3 text-[13px] text-muted">
										{assignees.length
											? "没有匹配的人"
											: "还没有责任人，先在「责任人」里添加"}
									</div>
								)}
							</ScrollArea>
						</>
					)}
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}
