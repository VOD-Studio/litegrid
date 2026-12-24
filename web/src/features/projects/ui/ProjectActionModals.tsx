import type { AdminDTO } from "@entities/admin/model/types";
import type { AssigneeDTO } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { ArrowRightLeft, Check, FolderKanban, Search, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

/**
 * 任务转派弹窗（支持单个任务或批量任务的负责人转派）。
 */
export function ReassignTasksModal({
	open,
	onClose,
	count,
	taskTitle,
	currentAssigneeId,
	assignees,
	submitting,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	count: number;
	taskTitle?: string;
	currentAssigneeId?: string | null;
	assignees: AssigneeDTO[];
	submitting: boolean;
	onConfirm: (targetAssigneeId: string | null) => Promise<void>;
}) {
	const [query, setQuery] = useState("");
	const [selectedId, setSelectedId] = useState<string>("");

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setSelectedId(currentAssigneeId ?? "");
	}, [open, currentAssigneeId]);

	const filtered = useMemo(() => {
		const kw = query.trim().toLowerCase();
		if (!kw) return assignees;
		return assignees.filter((a) =>
			`${a.name}${a.label}${a.phone ?? ""}`.toLowerCase().includes(kw),
		);
	}, [assignees, query]);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="转派任务负责人"
			side="center"
			width={440}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<div className="min-w-0">
					<h3 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
						<ArrowRightLeft className="size-4 text-brand" />
						{count > 1 ? `批量转派 ${count} 条任务` : "转派任务负责人"}
					</h3>
					{taskTitle && <p className="mt-0.5 truncate text-xs text-muted">{taskTitle}</p>}
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted hover:bg-paper-2"
				>
					<X className="size-4" />
				</button>
			</div>

			<div className="space-y-3 p-5 text-xs">
				<label className="relative block">
					<Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
					<input
						type="text"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="搜索工作成员姓名或部门…"
						className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 outline-none focus:border-brand"
					/>
				</label>

				<ScrollArea
					className="max-h-64 rounded-lg border border-border bg-paper"
					viewportClassName="p-1.5 space-y-1"
					aria-label="选择目标成员"
				>
					<button
						type="button"
						onClick={() => setSelectedId("")}
						className={cn(
							"flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition-colors",
							selectedId === ""
								? "bg-brand-soft font-semibold text-brand-deep"
								: "bg-white text-ink-2 hover:bg-paper-2",
						)}
					>
						<span>设为暂未指派</span>
						{selectedId === "" && <Check className="size-4 text-brand" />}
					</button>
					{filtered.map((a) => {
						const on = selectedId === a.id;
						return (
							<button
								key={a.id}
								type="button"
								onClick={() => setSelectedId(a.id)}
								className={cn(
									"flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition-colors",
									on
										? "bg-brand-soft font-semibold text-brand-deep"
										: "bg-white text-ink-2 hover:bg-paper-2",
								)}
							>
								<span className="min-w-0 truncate">
									{a.name}
									{a.label && (
										<span className="ml-1.5 font-normal text-muted">
											{a.label}
										</span>
									)}
								</span>
								{on && <Check className="size-4 shrink-0 text-brand" />}
							</button>
						);
					})}
					{filtered.length === 0 && (
						<div className="py-6 text-center text-muted">无匹配成员</div>
					)}
				</ScrollArea>

				<p className="text-[11px] text-muted">
					转派后将自动保留任务当前进度，并在历史记录中写入一条转派留痕。
				</p>

				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="button"
						disabled={submitting}
						onClick={() => void onConfirm(selectedId || null)}
						className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "正在转派…" : "确认转派"}
					</button>
				</div>
			</div>
		</Sheet>
	);
}

/**
 * 从系统用户库选择成员批量加入工作弹窗。
 */
export function AddProjectUsersModal({
	open,
	onClose,
	users,
	existingUserIds,
	submitting,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	users: AdminDTO[];
	existingUserIds: Set<string>;
	submitting: boolean;
	onConfirm: (userIds: string[]) => Promise<void>;
}) {
	const [query, setQuery] = useState("");
	const [picked, setPicked] = useState<string[]>([]);

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setPicked([]);
	}, [open]);

	const filtered = useMemo(() => {
		const kw = query.trim().toLowerCase();
		return users.filter((u) => {
			if (u.disabled) return false;
			if (!kw) return true;
			return [u.display_name, u.username, u.department ?? "", u.phone ?? ""].some((s) =>
				s.toLowerCase().includes(kw),
			);
		});
	}, [users, query]);

	const toggle = (id: string) =>
		setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="从系统用户添加工作成员"
			side="center"
			width={500}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<div>
					<h3 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
						<UserPlus className="size-4 text-brand" />
						从系统用户库添加成员
					</h3>
					<p className="mt-0.5 text-xs text-muted">
						勾选参与本工作的用户；加入后该用户可同时承接本工作任务与验收整改。
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted hover:bg-paper-2"
				>
					<X className="size-4" />
				</button>
			</div>

			<div className="space-y-3 p-5 text-xs">
				<label className="relative block">
					<Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
					<input
						type="text"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="搜索姓名、部门、账号或手机号…"
						className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 outline-none focus:border-brand"
					/>
				</label>

				<ScrollArea
					className="max-h-72 rounded-lg border border-border bg-paper"
					viewportClassName="p-1.5 space-y-1"
					aria-label="系统用户列表"
				>
					{filtered.length === 0 && (
						<div className="py-8 text-center text-muted">暂无可选用户</div>
					)}
					{filtered.map((u) => {
						const exists = existingUserIds.has(u.id);
						const checked = picked.includes(u.id);
						return (
							<button
								key={u.id}
								type="button"
								disabled={exists}
								onClick={() => toggle(u.id)}
								className={cn(
									"flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors",
									exists
										? "cursor-not-allowed bg-paper-2/70 text-muted opacity-70"
										: checked
											? "bg-brand-soft text-brand-deep"
											: "bg-white text-foreground hover:bg-paper-2",
								)}
							>
								<span
									className={cn(
										"flex size-4 shrink-0 items-center justify-center rounded border",
										exists || checked
											? "border-brand bg-brand text-white"
											: "border-slate-300 bg-white",
									)}
								>
									{(exists || checked) && <Check className="size-3" />}
								</span>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-2">
										<span className="truncate font-semibold">
											{u.display_name}
										</span>
										<span className="font-mono text-[11px] text-muted">
											@{u.username}
										</span>
									</div>
									{u.department && (
										<div className="truncate text-[11px] text-muted">
											{u.department}
										</div>
									)}
								</div>
								{exists && (
									<span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] text-slate-600">
										已在工作
									</span>
								)}
							</button>
						);
					})}
				</ScrollArea>

				<div className="flex items-center justify-between gap-2 pt-1">
					<span className="text-muted">
						已勾选 <strong className="num text-foreground">{picked.length}</strong>{" "}
						位用户
					</span>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={onClose}
							className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-ink-2 hover:bg-paper-2"
						>
							取消
						</button>
						<button
							type="button"
							disabled={picked.length === 0 || submitting}
							onClick={() => void onConfirm(picked)}
							className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-45"
						>
							{submitting ? "添加中…" : `加入工作 (${picked.length})`}
						</button>
					</div>
				</div>
			</div>
		</Sheet>
	);
}

/**
 * 多工作绑定弹窗（复用给：超级管理员配置管理员负责的工作范围 & 管理员配置普通用户参与的多个工作）。
 */
export function ProjectScopeModal({
	open,
	onClose,
	title,
	description,
	projects,
	initialSelectedIds,
	submitting,
	onSave,
	searchPlaceholder = "搜索名称…",
	itemUnit = "项",
}: {
	open: boolean;
	onClose: () => void;
	title: string;
	description: string;
	projects: Array<{
		id: string;
		title: string;
		description?: string;
		average_progress?: number;
	}>;
	initialSelectedIds: string[];
	submitting: boolean;
	onSave: (projectIds: string[]) => Promise<void>;
	searchPlaceholder?: string;
	itemUnit?: string;
}) {
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState<string[]>([]);

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setSelected(initialSelectedIds);
	}, [open, initialSelectedIds]);

	const filtered = useMemo(() => {
		const kw = query.trim().toLowerCase();
		if (!kw) return projects;
		return projects.filter((p) =>
			`${p.title}${p.description ?? ""}`.toLowerCase().includes(kw),
		);
	}, [projects, query]);

	const toggle = (id: string) =>
		setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={title}
			side="center"
			width={480}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<div className="min-w-0">
					<h3 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
						<FolderKanban className="size-4 text-brand" />
						{title}
					</h3>
					<p className="mt-0.5 text-xs text-muted">{description}</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted hover:bg-paper-2"
				>
					<X className="size-4" />
				</button>
			</div>

			<div className="space-y-3 p-5 text-xs">
				<div className="flex items-center gap-2">
					<label className="relative flex-1">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
						<input
							type="text"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={searchPlaceholder}
							className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 outline-none focus:border-brand"
						/>
					</label>
					<button
						type="button"
						onClick={() =>
							setSelected(
								selected.length === projects.length
									? []
									: projects.map((p) => p.id),
							)
						}
						className="h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-3 font-medium text-ink-2 hover:bg-paper-2"
					>
						{selected.length === projects.length ? "清空" : "全选"}
					</button>
				</div>

				<ScrollArea
					className="max-h-72 rounded-lg border border-border bg-paper"
					viewportClassName="p-1.5 space-y-1"
					aria-label="可选项列表"
				>
					{filtered.length === 0 && (
						<div className="py-8 text-center text-muted">暂无可选项</div>
					)}
					{filtered.map((p) => {
						const on = selected.includes(p.id);
						return (
							<button
								key={p.id}
								type="button"
								onClick={() => toggle(p.id)}
								className={cn(
									"flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors",
									on
										? "bg-brand-soft text-brand-deep"
										: "bg-white text-foreground hover:bg-paper-2",
								)}
							>
								<span
									className={cn(
										"flex size-4 shrink-0 items-center justify-center rounded border",
										on
											? "border-brand bg-brand text-white"
											: "border-slate-300 bg-white",
									)}
								>
									{on && <Check className="size-3" />}
								</span>
								<div className="min-w-0 flex-1">
									<div className="truncate font-semibold">{p.title}</div>
									{p.description && (
										<div className="truncate text-[11px] text-muted">
											{p.description}
										</div>
									)}
								</div>
								{p.average_progress !== undefined && (
									<span className="num shrink-0 text-[11px] text-muted">
										{p.average_progress}%
									</span>
								)}
							</button>
						);
					})}
				</ScrollArea>

				<div className="flex items-center justify-between gap-2 pt-1">
					<span className="text-muted">
						已选 <strong className="num text-foreground">{selected.length}</strong>{" "}
						{itemUnit}
					</span>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={onClose}
							className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-ink-2 hover:bg-paper-2"
						>
							取消
						</button>
						<button
							type="button"
							disabled={submitting}
							onClick={() => void onSave(selected)}
							className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
						>
							{submitting ? "保存中…" : "保存配置"}
						</button>
					</div>
				</div>
			</div>
		</Sheet>
	);
}
