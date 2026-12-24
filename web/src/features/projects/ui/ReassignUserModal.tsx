import type { MemberOverviewDTO } from "@features/projects/api/members-api";
import { cn } from "@shared/lib/cn";
import { DialogShell } from "@shared/ui/DialogShell";
import { Check, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

/**
 * 跨容器批量 / 单条任务转派弹窗（按系统人员列表搜索并选择目标接收人）。
 */
export function ReassignUserModal({
	open,
	onClose,
	members,
	taskCount,
	taskTitle,
	excludeUserId,
	submitting,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	members: MemberOverviewDTO[];
	taskCount: number;
	taskTitle?: string;
	excludeUserId?: string;
	submitting?: boolean;
	onConfirm: (targetUserId: string | null) => Promise<void>;
}) {
	const [query, setQuery] = useState("");
	const [selectedUserId, setSelectedUserId] = useState<string>("");

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setSelectedUserId("");
	}, [open]);

	const filtered = useMemo(() => {
		const kw = query.trim().toLowerCase();
		return members.filter((m) => {
			if (m.disabled) return false;
			if (!kw) return true;
			return [m.display_name, m.department, m.phone].some((s) =>
				s.toLowerCase().includes(kw),
			);
		});
	}, [members, query]);

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title={taskCount > 1 ? `批量转派 ${taskCount} 条任务` : "转派任务负责人"}
			description={
				taskTitle
					? `将「${taskTitle}」转派给其他人员，系统将自动记录转派审计日志。`
					: "选择目标接收人员，转派后任务将即时出现在对方看板中。"
			}
			size="sm"
		>
			<div className="space-y-4 px-1 pb-2">
				<label className="relative block">
					<Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
					<input
						type="text"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="搜索人员姓名、部门或手机号…"
						className="h-9 w-full rounded-lg border border-line bg-paper pr-3 pl-9 text-xs text-foreground outline-none focus:border-brand focus:bg-white"
					/>
				</label>

				<div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-line p-1.5">
					<button
						type="button"
						onClick={() => setSelectedUserId("__unassigned__")}
						className={cn(
							"flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors",
							selectedUserId === "__unassigned__"
								? "bg-brand-soft font-semibold text-brand-deep"
								: "text-muted hover:bg-paper hover:text-foreground",
						)}
					>
						<span>设为暂不指派</span>
						{selectedUserId === "__unassigned__" && (
							<Check className="size-3.5 text-brand" />
						)}
					</button>

					{filtered.map((m) => {
						const active = selectedUserId === m.id;
						const isCurrent = excludeUserId === m.id;
						return (
							<button
								key={m.id}
								type="button"
								onClick={() => setSelectedUserId(m.id)}
								className={cn(
									"flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors",
									active
										? "bg-brand-soft text-brand-deep"
										: "text-foreground hover:bg-paper",
								)}
							>
								<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-700">
									{m.display_name.slice(0, 1)}
								</span>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5">
										<span className="truncate font-semibold">
											{m.display_name}
										</span>
										{isCurrent && (
											<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-muted">
												当前负责人
											</span>
										)}
									</div>
									{(m.department || m.phone) && (
										<div className="truncate text-[11px] text-muted">
											{m.department}
											{m.department && m.phone ? " · " : ""}
											{m.phone}
										</div>
									)}
								</div>
								<span className="num shrink-0 text-[11px] text-muted">
									{m.task_total} 项
								</span>
								{active && <Check className="size-3.5 shrink-0 text-brand" />}
							</button>
						);
					})}

					{filtered.length === 0 && (
						<div className="py-6 text-center text-xs text-muted">未找到匹配人员</div>
					)}
				</div>

				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 text-xs font-medium text-foreground hover:bg-paper"
					>
						取消
					</button>
					<button
						type="button"
						disabled={!selectedUserId || submitting}
						onClick={() =>
							void onConfirm(
								selectedUserId === "__unassigned__" ? null : selectedUserId,
							)
						}
						className="h-9 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "转派中…" : "确认转派"}
					</button>
				</div>
			</div>
		</DialogShell>
	);
}
