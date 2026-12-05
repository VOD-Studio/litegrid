import type { FormDTO, FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { useAdminForms, useDeleteForm } from "@features/admin-forms/api/forms-api";
import { FormModal } from "@features/admin-forms/ui/FormModal";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { Button, Spinner } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import {
	ArrowRight,
	ClipboardList,
	Edit3,
	KeyRound,
	Plus,
	Search,
	Share2,
	Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/")({
	component: AdminFormsPage,
});

function AdminFormsPage() {
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [statusFilter, setStatusFilter] = useState<"" | FormStatus>("");
	const [createOpen, setCreateOpen] = useState(false);
	const [editingForm, setEditingForm] = useState<FormDTO | null>(null);
	const [shareForm, setShareForm] = useState<FormDTO | null>(null);

	const { data: forms = [], isLoading } = useAdminForms(query, statusFilter);
	const deleteForm = useDeleteForm();

	const handleDelete = async (f: FormSummaryDTO) => {
		if (
			!window.confirm(`确定永久删除表单「${f.title}」及其全部问题和照片吗？此操作不可撤销。`)
		) {
			return;
		}
		try {
			await deleteForm.mutateAsync(f.id);
			toast.success("已删除表单");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	const columns = useMemo<ColumnDef<FormSummaryDTO>[]>(
		() => [
			{
				header: "表单名称",
				accessorKey: "title",
				cell: ({ row }) => {
					const f = row.original;
					return (
						<div className="min-w-[200px]">
							<Link
								to="/admin/forms/$formId"
								params={{ formId: f.id }}
								className="inline-flex items-center gap-1.5 font-medium text-zinc-900 hover:text-blue-600"
							>
								<span>{f.title}</span>
								{f.has_passcode && (
									<span title="已启用访问口令" className="text-zinc-400">
										<KeyRound className="size-3.5" />
									</span>
								)}
							</Link>
							{f.description && (
								<p className="mt-0.5 line-clamp-1 text-xs text-zinc-500">
									{f.description}
								</p>
							)}
						</div>
					);
				},
			},
			{
				header: "状态",
				accessorKey: "status",
				cell: ({ row }) => <FormStatusBadge status={row.original.status} />,
			},
			{
				header: "责任人数",
				accessorKey: "assignee_count",
				cell: ({ row }) => (
					<span className="text-sm text-zinc-700">{row.original.assignee_count} 人</span>
				),
			},
			{
				header: "整改进度",
				id: "progress",
				cell: ({ row }) => {
					const p = row.original.progress;
					return (
						<div className="min-w-[140px] space-y-1">
							<div className="flex items-center justify-between text-xs">
								<span className="font-medium text-zinc-800">
									{p.rectified} / {p.total}
								</span>
								<span className="text-zinc-500">{p.completion_rate}%</span>
							</div>
							<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
								<div
									className="h-full rounded-full bg-emerald-500 transition-all"
									style={{ width: `${p.completion_rate}%` }}
								/>
							</div>
						</div>
					);
				},
			},
			{
				header: "最近更新",
				accessorKey: "updated_at",
				cell: ({ row }) => (
					<span className="whitespace-nowrap text-xs text-zinc-500">
						{formatDateTime(row.original.updated_at)}
					</span>
				),
			},
			{
				header: "操作",
				id: "actions",
				cell: ({ row }) => {
					const f = row.original;
					return (
						<div className="flex items-center justify-end gap-1">
							<Button
								size="sm"
								variant="ghost"
								onPress={() => setShareForm(f)}
								aria-label="分享链接"
							>
								<Share2 className="size-3.5" />
								分享
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onPress={() => setEditingForm(f)}
								aria-label="编辑表单"
							>
								<Edit3 className="size-3.5" />
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onPress={() => void handleDelete(f)}
								aria-label="删除表单"
							>
								<Trash2 className="size-3.5 text-red-500" />
							</Button>
							<Link
								to="/admin/forms/$formId"
								params={{ formId: f.id }}
								className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
							>
								管理
								<ArrowRight className="size-3.5" />
							</Link>
						</div>
					);
				},
			},
		],
		[],
	);

	const table = useReactTable({
		data: forms,
		columns,
		getCoreRowModel: getCoreRowModel(),
	});

	return (
		<PageShell
			action={
				<Button variant="primary" size="sm" onPress={() => setCreateOpen(true)}>
					<Plus className="size-4" />
					新建整改表单
				</Button>
			}
			sticky={
				<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
					<div className="relative flex-1 sm:max-w-xs">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
						<input
							type="search"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder="搜索表单标题..."
							className="h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 pr-3 pl-9 text-sm text-zinc-900 outline-none focus:border-blue-500 focus:bg-white"
						/>
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						{(
							[
								{ value: "", label: "全部" },
								{ value: "open", label: "收集中" },
								{ value: "draft", label: "草稿" },
								{ value: "closed", label: "已关闭" },
							] as const
						).map((tab) => (
							<button
								key={tab.value || "all"}
								type="button"
								onClick={() => setStatusFilter(tab.value)}
								className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
									statusFilter === tab.value
										? "bg-zinc-900 text-white"
										: "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70"
								}`}
							>
								{tab.label}
							</button>
						))}
					</div>
				</div>
			}
		>
			{isLoading ? (
				<div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
					<Spinner size="sm" />
					正在加载整改表单...
				</div>
			) : forms.length === 0 ? (
				<div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-200 py-16 text-center">
					<div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500">
						<ClipboardList className="size-6" />
					</div>
					<p className="text-base font-medium text-zinc-900">还没有整改表单</p>
					<p className="mt-1 text-xs text-zinc-500">
						创建表单后即可导入责任人名单、拍照录入问题并生成移动端分享链接
					</p>
					<div className="mt-4">
						<Button variant="primary" size="sm" onPress={() => setCreateOpen(true)}>
							<Plus className="size-4" />
							新建第一个表单
						</Button>
					</div>
				</div>
			) : (
				<div className="overflow-x-auto rounded-2xl border border-zinc-200/90">
					<table className="w-full border-collapse text-left text-sm">
						<thead>
							{table.getHeaderGroups().map((hg) => (
								<tr
									key={hg.id}
									className="border-b border-zinc-200/80 bg-zinc-50/70"
								>
									{hg.headers.map((header) => (
										<th
											key={header.id}
											className="px-4 py-3 text-xs font-semibold text-zinc-500 last:text-right"
										>
											{header.isPlaceholder
												? null
												: flexRender(
														header.column.columnDef.header,
														header.getContext(),
													)}
										</th>
									))}
								</tr>
							))}
						</thead>
						<tbody className="divide-y divide-zinc-100 bg-white">
							{table.getRowModel().rows.map((row) => (
								<tr key={row.id} className="transition hover:bg-zinc-50/70">
									{row.getVisibleCells().map((cell) => (
										<td key={cell.id} className="px-4 py-3.5 align-middle">
											{flexRender(
												cell.column.columnDef.cell,
												cell.getContext(),
											)}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}

			{createOpen && (
				<FormModal
					open={createOpen}
					onClose={() => setCreateOpen(false)}
					onCreated={(created) => {
						void navigate({
							to: "/admin/forms/$formId",
							params: { formId: created.id },
						});
					}}
				/>
			)}
			{editingForm && (
				<FormModal
					open={Boolean(editingForm)}
					editing={editingForm}
					onClose={() => setEditingForm(null)}
				/>
			)}
			{shareForm && (
				<ShareLinkDialog
					open={Boolean(shareForm)}
					form={shareForm}
					onClose={() => setShareForm(null)}
				/>
			)}
		</PageShell>
	);
}
