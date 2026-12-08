import type { FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { IssueStatusIcon } from "@entities/form/ui/StatusBadge";
import {
	useAdminAssignees,
	useAdminForms,
	useCreateGlobalExport,
	useDeleteForm,
	useGlobalExports,
	useUpdateFormById,
} from "@features/admin-forms/api/forms-api";
import { DuplicateFormDialog } from "@features/admin-forms/ui/DuplicateFormDialog";
import { FormModal } from "@features/admin-forms/ui/FormModal";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { cn } from "@shared/lib/cn";
import { formatRelativeTime } from "@shared/lib/date";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { Segmented } from "@shared/ui/Segmented";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	BarChart3,
	Check,
	ChevronDown,
	Copy,
	Download,
	ExternalLink,
	Link2,
	MoreHorizontal,
	PauseCircle,
	Pencil,
	PlayCircle,
	Plus,
	Search,
	Trash2,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	Button as AriaButton,
	Menu,
	MenuItem,
	MenuTrigger,
	Popover,
	Separator,
} from "react-aria-components";
import { toast } from "sonner";

interface FormsListSearch {
	status?: FormStatus;
}

export const Route = createFileRoute("/admin/")({
	validateSearch: (search: Record<string, unknown>): FormsListSearch => {
		const raw = search.status;
		if (raw === "open" || raw === "draft" || raw === "closed") {
			return { status: raw };
		}
		return {};
	},
	component: AdminFormsListPage,
});

type TabKey = "all" | FormStatus;

const GROUPS: Array<{ status: FormStatus; label: string }> = [
	{ status: "open", label: "正在收集" },
	{ status: "draft", label: "草稿" },
	{ status: "closed", label: "已关闭" },
];

/** 删除延迟提交时长：期间可撤销，到点才真正调用删除接口 */
const UNDO_MS = 5000;

/**
 * 表单列表：按状态分组的轻量行列表，支持搜索、分组折叠、多选批量导出 / 关闭收集，
 * 行内菜单完成分享、编辑、复制、启停与删除（删除可在 5 秒内撤销）。
 */
function AdminFormsListPage() {
	const { status } = Route.useSearch();
	const navigate = useNavigate();
	const tab: TabKey = status ?? "all";
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
	const [hidden, setHidden] = useState<Record<string, boolean>>({});

	const [shareTarget, setShareTarget] = useState<FormSummaryDTO | null>(null);
	const [editingTarget, setEditingTarget] = useState<FormSummaryDTO | null>(null);
	const [duplicateTarget, setDuplicateTarget] = useState<FormSummaryDTO | null>(null);

	const { data: allForms = [], isLoading } = useAdminForms("", "");
	const { data: shareAssignees = [] } = useAdminAssignees(shareTarget?.id ?? "");
	const updateForm = useUpdateFormById();
	const deleteForm = useDeleteForm();
	const createGlobalExport = useCreateGlobalExport();
	const { data: globalJobs = [] } = useGlobalExports();
	const autoDownloadJobId = useRef<string | null>(null);
	const [exporting, setExporting] = useState(false);

	useEffect(() => {
		if (!autoDownloadJobId.current) return;
		const matched = globalJobs.find((j) => j.id === autoDownloadJobId.current);
		if (!matched) return;
		if (matched.status === "completed" && matched.download_url) {
			autoDownloadJobId.current = null;
			setExporting(false);
			setSelected([]);
			toast.success("导出包已生成，开始下载");
			const a = document.createElement("a");
			a.href = matched.download_url;
			a.download = "";
			document.body.appendChild(a);
			a.click();
			a.remove();
		} else if (matched.status === "failed") {
			autoDownloadJobId.current = null;
			setExporting(false);
			toast.error(matched.error_message || "批量导出失败");
		}
	}, [globalJobs]);

	const forms = useMemo(() => allForms.filter((f) => !hidden[f.id]), [allForms, hidden]);
	const counts = useMemo(
		() => ({
			all: forms.length,
			open: forms.filter((f) => f.status === "open").length,
			draft: forms.filter((f) => f.status === "draft").length,
			closed: forms.filter((f) => f.status === "closed").length,
		}),
		[forms],
	);
	const visible = useMemo(() => {
		const q = search.trim().toLowerCase();
		return forms.filter(
			(f) =>
				(tab === "all" || f.status === tab) &&
				(!q ||
					f.title.toLowerCase().includes(q) ||
					f.description.toLowerCase().includes(q)),
		);
	}, [forms, tab, search]);

	const review = useMemo(() => {
		const withSubs = forms.filter(
			(f) => f.status === "open" && f.progress.rectified + f.progress.partial > 0,
		);
		return {
			count: withSubs.reduce((n, f) => n + f.progress.rectified + f.progress.partial, 0),
			firstId: withSubs[0]?.id ?? null,
		};
	}, [forms]);

	const openForm = (f: FormSummaryDTO) => {
		if (f.status === "draft") {
			void navigate({ to: "/admin/forms/$formId/setup", params: { formId: f.id } });
		} else {
			void navigate({ to: "/admin/forms/$formId", params: { formId: f.id } });
		}
	};

	const toggleStatus = async (f: FormSummaryDTO) => {
		const next: FormStatus = f.status === "open" ? "closed" : "open";
		try {
			await updateForm.mutateAsync({ formId: f.id, status: next });
			toast.success(
				next === "open" ? `「${f.title}」已开始收集` : `「${f.title}」已关闭收集`,
			);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "切换状态失败");
		}
	};

	const copyShareLink = async (f: FormSummaryDTO) => {
		try {
			await navigator.clipboard.writeText(`${window.location.origin}/f/${f.share_token}`);
			toast.success(`已复制「${f.title}」的分享链接`);
		} catch {
			toast.error("复制失败，请在分享窗口中手动复制");
		}
	};

	const deleteWithUndo = (f: FormSummaryDTO) => {
		setHidden((h) => ({ ...h, [f.id]: true }));
		setSelected((s) => s.filter((id) => id !== f.id));
		let undone = false;
		const timer = setTimeout(() => {
			if (undone) return;
			deleteForm.mutate(f.id, {
				onError: (err) => {
					setHidden((h) => ({ ...h, [f.id]: false }));
					toast.error(err instanceof Error ? err.message : "删除表单失败");
				},
			});
		}, UNDO_MS);
		toast(`已删除「${f.title}」`, {
			duration: UNDO_MS,
			action: {
				label: "撤销",
				onClick: () => {
					undone = true;
					clearTimeout(timer);
					setHidden((h) => ({ ...h, [f.id]: false }));
				},
			},
		});
	};

	const exportSelected = async () => {
		if (!selected.length || exporting) return;
		try {
			const job = await createGlobalExport.mutateAsync({ form_ids: selected });
			autoDownloadJobId.current = job.id;
			setExporting(true);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建导出任务失败");
		}
	};

	const closeSelected = async () => {
		const targets = forms.filter((f) => selected.includes(f.id) && f.status === "open");
		if (!targets.length) {
			toast("所选表单都没有在收集");
			return;
		}
		try {
			await Promise.all(
				targets.map((f) => updateForm.mutateAsync({ formId: f.id, status: "closed" })),
			);
			setSelected([]);
			toast.success(`已关闭 ${targets.length} 个表单的收集`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "关闭收集失败");
		}
	};

	const toggleSelect = (id: string) =>
		setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

	const groups = GROUPS.filter((g) => tab === "all" || tab === g.status)
		.map((g) => ({ ...g, rows: visible.filter((f) => f.status === g.status) }))
		.filter((g) => g.rows.length > 0);

	let rowIndex = 0;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 px-5 pt-7 pb-4 md:px-10">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h1 className="font-serif text-[30px] leading-tight font-medium">
							整改表单
						</h1>
						<p className="mt-2 text-muted">
							<span className="num font-semibold text-foreground">{counts.open}</span>{" "}
							个表单正在收集
							{review.count > 0 && review.firstId && (
								<>
									，
									<Link
										to="/admin/forms/$formId"
										params={{ formId: review.firstId }}
										search={{ tab: "submissions" }}
										className="font-medium text-clay-strong hover:text-clay-deep"
									>
										<span className="num">{review.count}</span> 条整改可以复核 →
									</Link>
								</>
							)}
						</p>
					</div>
					<div className="flex items-center gap-2">
						<label className="flex h-9 w-[220px] items-center gap-2 rounded-[10px] bg-ivory-2 px-3 text-muted transition-colors focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)] hover:bg-oat">
							<Search className="size-4 shrink-0" />
							<input
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="搜索表单"
								aria-label="搜索表单"
								className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted"
							/>
							{search && (
								<button
									type="button"
									onClick={() => setSearch("")}
									aria-label="清除搜索"
								>
									<X className="size-3.5" />
								</button>
							)}
						</label>
						<Link
							to="/admin/reports"
							className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-ivory-2 px-3.5 font-medium text-ink-2 transition-colors hover:bg-oat hover:text-foreground"
						>
							<BarChart3 className="size-4" />
							每日进度
						</Link>
						<Link
							to="/admin/forms/new"
							className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-clay-strong px-4 font-medium text-white transition-colors hover:bg-clay-deep active:scale-[0.97]"
						>
							<Plus className="size-4" />
							新建表单
						</Link>
					</div>
				</div>
				<div className="mt-5">
					<Segmented
						ariaLabel="按状态筛选"
						value={tab}
						onChange={(k) => {
							setSelected([]);
							void navigate({
								to: "/admin",
								search: k === "all" ? {} : { status: k },
							});
						}}
						options={[
							{ value: "all", label: "全部", count: counts.all },
							{ value: "open", label: "收集中", count: counts.open },
							{ value: "draft", label: "草稿", count: counts.draft },
							{ value: "closed", label: "已关闭", count: counts.closed },
						]}
					/>
				</div>
			</header>

			<div className="min-h-0 flex-1 overflow-y-auto px-3 pb-28 md:px-7">
				{isLoading &&
					[0, 1, 2, 3].map((i) => (
						<div key={i} className="flex h-14 items-center gap-3.5 px-3">
							<span className="size-[30px] animate-pulse rounded-full bg-oat" />
							<span className="h-3.5 w-64 animate-pulse rounded bg-oat" />
						</div>
					))}

				{!isLoading && forms.length === 0 && (
					<div className="flex flex-col items-center px-6 py-20 text-center">
						<p className="font-serif text-xl">还没有整改表单</p>
						<p className="mt-2 max-w-sm text-muted">
							新建一张表单，粘贴责任人名单、列出问题，发布后把链接发给大家即可。
						</p>
						<Link
							to="/admin/forms/new"
							className="mt-6 inline-flex h-10 items-center gap-2 rounded-[10px] bg-clay-strong px-5 font-medium text-white hover:bg-clay-deep"
						>
							<Plus className="size-4" />
							新建第一张表单
						</Link>
					</div>
				)}

				{!isLoading && forms.length > 0 && visible.length === 0 && (
					<div className="py-16 text-center text-muted">
						没有找到匹配的表单
						<button
							type="button"
							onClick={() => {
								setSearch("");
								void navigate({ to: "/admin", search: {} });
							}}
							className="ml-2 font-medium text-clay-strong"
						>
							清除筛选
						</button>
					</div>
				)}

				{groups.map((g) => {
					const isClosed = !!collapsed[g.status];
					return (
						<section key={g.status}>
							<button
								type="button"
								onClick={() =>
									setCollapsed((c) => ({ ...c, [g.status]: !isClosed }))
								}
								aria-expanded={!isClosed}
								className="mt-2 flex h-10 items-center gap-2 rounded-lg px-3 text-[13px] font-medium text-muted transition-colors hover:text-foreground"
							>
								<ChevronDown
									className={cn(
										"size-3.5 transition-transform duration-300",
										isClosed && "-rotate-90",
									)}
								/>
								{g.label}
								<span className="num">{g.rows.length}</span>
							</button>
							<div className="lg-collapse" data-open={!isClosed}>
								<div>
									{g.rows.map((f) => (
										<FormRow
											key={f.id}
											form={f}
											index={rowIndex++}
											checked={selected.includes(f.id)}
											anySelected={selected.length > 0}
											onToggleSelect={() => toggleSelect(f.id)}
											onOpen={() => openForm(f)}
											onAction={(key) => {
												if (key === "open") openForm(f);
												else if (key === "share") setShareTarget(f);
												else if (key === "copy") void copyShareLink(f);
												else if (key === "edit") setEditingTarget(f);
												else if (key === "duplicate") setDuplicateTarget(f);
												else if (key === "toggle") void toggleStatus(f);
												else if (key === "delete") deleteWithUndo(f);
											}}
										/>
									))}
								</div>
							</div>
						</section>
					);
				})}
			</div>

			{/* 批量操作条 */}
			<div
				role="region"
				aria-label="批量操作"
				className={cn(
					"absolute bottom-7 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-[14px] bg-ink p-1.5 text-white shadow-[var(--shadow-soft)] transition-all duration-300",
					selected.length
						? "translate-y-0 opacity-100"
						: "pointer-events-none translate-y-4 opacity-0",
				)}
			>
				<span className="min-w-[84px] px-3 font-medium">
					已选 <span className="num text-[15px]">{selected.length}</span> 个
				</span>
				<button
					type="button"
					onClick={() => void exportSelected()}
					className="relative inline-flex h-[34px] w-[118px] items-center justify-center gap-2 overflow-hidden rounded-[9px] font-medium text-oat-2 transition-colors hover:bg-white/10 hover:text-white"
				>
					<Download className="size-4" />
					{exporting ? "正在打包…" : "导出"}
					{exporting && (
						<span className="absolute bottom-0 left-0 h-0.5 w-full origin-left animate-pulse bg-clay" />
					)}
				</button>
				<button
					type="button"
					onClick={() => void closeSelected()}
					className="inline-flex h-[34px] items-center gap-2 rounded-[9px] px-3 font-medium text-oat-2 transition-colors hover:bg-white/10 hover:text-white"
				>
					<PauseCircle className="size-4" />
					关闭收集
				</button>
				<button
					type="button"
					onClick={() => setSelected([])}
					aria-label="取消选择"
					className="inline-flex size-[34px] items-center justify-center rounded-[9px] text-oat-2 hover:bg-white/10 hover:text-white"
				>
					<X className="size-4" />
				</button>
			</div>

			{shareTarget && (
				<ShareLinkDialog
					open={Boolean(shareTarget)}
					onClose={() => setShareTarget(null)}
					form={shareTarget}
					assignees={shareAssignees}
				/>
			)}
			{editingTarget && (
				<FormModal
					key={editingTarget.id}
					open={Boolean(editingTarget)}
					onClose={() => setEditingTarget(null)}
					editing={editingTarget}
				/>
			)}
			{duplicateTarget && (
				<DuplicateFormDialog
					key={duplicateTarget.id}
					open={Boolean(duplicateTarget)}
					onClose={() => setDuplicateTarget(null)}
					sourceForm={duplicateTarget}
					onDuplicated={(created) =>
						void navigate({
							to: "/admin/forms/$formId/setup",
							params: { formId: created.id },
						})
					}
				/>
			)}
		</div>
	);
}

type RowAction = "open" | "share" | "copy" | "edit" | "duplicate" | "toggle" | "delete";

function FormRow({
	form: f,
	index,
	checked,
	anySelected,
	onToggleSelect,
	onOpen,
	onAction,
}: {
	form: FormSummaryDTO;
	index: number;
	checked: boolean;
	anySelected: boolean;
	onToggleSelect: () => void;
	onOpen: () => void;
	onAction: (key: RowAction) => void;
}) {
	const p = f.progress;
	const ratio = p.total ? p.rectified / p.total : 0;
	const sub =
		f.status === "draft"
			? p.total
				? `${p.total} 个问题已配置，尚未发布`
				: "还在配置中"
			: `${f.assignee_count} 位责任人 · ${f.submitted_assignee_count} 人已提交`;
	const counts: Array<{ status: "rectified" | "partial" | "rejected" | "pending"; n: number }> = [
		{ status: "rectified", n: p.rectified },
		{ status: "partial", n: p.partial },
		{ status: "rejected", n: p.rejected },
		{ status: "pending", n: p.pending },
	];

	return (
		<div
			className={cn(
				"lg-rise group relative flex h-14 items-center rounded-xl pr-2.5 pl-1 transition-colors",
				checked ? "bg-clay-soft" : "hover:bg-ivory",
			)}
			style={{ "--i": Math.min(index, 10) } as React.CSSProperties}
		>
			<button
				type="button"
				onClick={onToggleSelect}
				aria-label={`选择 ${f.title}`}
				aria-pressed={checked}
				className={cn(
					"flex h-14 w-9 shrink-0 items-center justify-center transition-opacity",
					checked || anySelected
						? "opacity-100"
						: "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
				)}
			>
				<span
					className={cn(
						"flex size-[17px] items-center justify-center rounded-[5px] transition-colors",
						checked
							? "bg-clay-strong text-white"
							: "bg-white shadow-[inset_0_0_0_1.5px_#c2c0b6]",
					)}
				>
					{checked && <Check className="lg-pop size-3" strokeWidth={3.5} />}
				</span>
			</button>

			<button
				type="button"
				onClick={onOpen}
				className="flex h-14 min-w-0 flex-1 items-center gap-3.5 text-left"
			>
				<ProgressRing
					value={ratio}
					size={30}
					stroke={3.5}
					dashedTrack={f.status === "draft"}
					label={`完成 ${Math.round(ratio * 100)}%`}
				/>
				<span className="flex min-w-0 flex-col gap-0.5">
					<span className="flex min-w-0 items-center gap-2">
						<span className="truncate text-[14.5px] font-medium">{f.title}</span>
						<span className="shrink-0 rounded-md bg-ivory-2 px-1.5 py-0.5 text-xs text-muted group-hover:bg-white">
							{f.collection_mode === "self_report" ? "自助上报" : "指派"}
						</span>
					</span>
					<span className="truncate text-[12.5px] text-muted">{sub}</span>
				</span>
				<span className="flex-1" />
				<span className="hidden w-[232px] shrink-0 justify-end gap-3.5 md:flex">
					{p.total === 0 ? (
						<span className="text-[13px] text-muted">还没有问题</span>
					) : (
						counts
							.filter((c) => c.n > 0)
							.map((c) => (
								<span
									key={c.status}
									className="inline-flex items-center gap-1.5 text-[13px] text-ink-2"
								>
									<IssueStatusIcon status={c.status} />
									<span className="num">{c.n}</span>
								</span>
							))
					)}
				</span>
				<span className="hidden w-24 shrink-0 text-right text-[13px] text-muted md:block">
					{f.status === "draft"
						? formatRelativeTime(f.updated_at)
						: formatRelativeTime(f.latest_submitted_at, "暂无提交")}
				</span>
			</button>

			<MenuTrigger>
				<AriaButton
					aria-label={`${f.title} 的更多操作`}
					className="ml-2.5 flex size-8 shrink-0 items-center justify-center rounded-[9px] text-muted opacity-0 transition hover:bg-oat hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[pressed]:opacity-100"
				>
					<MoreHorizontal className="size-[18px]" />
				</AriaButton>
				<Popover placement="bottom end" offset={6} className="lg-popover w-[228px]">
					<Menu
						aria-label="表单操作"
						className="outline-none"
						onAction={(key) => onAction(key as RowAction)}
					>
						<MenuItem id="open" className="lg-menu-item">
							<ExternalLink className="size-4" />
							{f.status === "draft" ? "继续设置" : "打开工作台"}
						</MenuItem>
						{f.status !== "draft" && (
							<MenuItem id="share" className="lg-menu-item">
								<Link2 className="size-4" />
								分享与口令
							</MenuItem>
						)}
						{f.status === "open" && (
							<MenuItem id="copy" className="lg-menu-item">
								<Copy className="size-4" />
								复制分享链接
							</MenuItem>
						)}
						<MenuItem id="edit" className="lg-menu-item">
							<Pencil className="size-4" />
							编辑名称与须知
						</MenuItem>
						<MenuItem id="duplicate" className="lg-menu-item">
							<Copy className="size-4" />
							复制为新表单
						</MenuItem>
						{f.status !== "draft" && (
							<MenuItem id="toggle" className="lg-menu-item">
								{f.status === "open" ? (
									<PauseCircle className="size-4" />
								) : (
									<PlayCircle className="size-4" />
								)}
								{f.status === "open" ? "关闭收集" : "重新开启收集"}
							</MenuItem>
						)}
						<Separator className="lg-menu-sep" />
						<MenuItem id="delete" className="lg-menu-item" data-danger="true">
							<Trash2 className="size-4" />
							删除
						</MenuItem>
					</Menu>
				</Popover>
			</MenuTrigger>
		</div>
	);
}
