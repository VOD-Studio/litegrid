import type { FormDTO, FormStatus, FormSummaryDTO } from "@entities/form/model/types";
import { FormStatusBadge } from "@entities/form/ui/StatusBadge";
import { useAdminForms, useDeleteForm } from "@features/admin-forms/api/forms-api";
import { FormModal } from "@features/admin-forms/ui/FormModal";
import { ShareLinkDialog } from "@features/admin-forms/ui/ShareLinkDialog";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { Button, Card, ProgressBar, SearchField, Spinner, Tabs } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowRight, ClipboardList, Edit3, KeyRound, Plus, Share2, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/")({
	component: AdminFormsPage,
});

function AdminFormsPage() {
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [statusTab, setStatusTab] = useState<string>("all");
	const [createOpen, setCreateOpen] = useState(false);
	const [editingForm, setEditingForm] = useState<FormDTO | null>(null);
	const [shareForm, setShareForm] = useState<FormDTO | null>(null);

	const statusFilter = statusTab === "all" ? "" : (statusTab as FormStatus);
	const { data: forms = [], isLoading } = useAdminForms(query, statusFilter);
	const deleteForm = useDeleteForm();

	const handleDelete = useCallback(
		async (f: FormSummaryDTO) => {
			if (
				!window.confirm(
					`确定永久删除表单「${f.title}」及其全部问题和照片吗？此操作不可撤销。`,
				)
			) {
				return;
			}
			try {
				await deleteForm.mutateAsync(f.id);
				toast.success("已删除表单");
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "删除失败");
			}
		},
		[deleteForm],
	);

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
								className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-accent"
							>
								<span>{f.title}</span>
								{f.has_passcode && (
									<span title="已启用访问口令" className="text-muted">
										<KeyRound className="size-3.5" />
									</span>
								)}
							</Link>
							{f.description && (
								<p className="mt-0.5 line-clamp-1 text-xs text-muted">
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
					<span className="text-sm text-foreground">
						{row.original.assignee_count} 人
					</span>
				),
			},
			{
				header: "整改进度",
				id: "progress",
				cell: ({ row }) => {
					const p = row.original.progress;
					return (
						<ProgressBar
							aria-label="整改进度"
							value={p.completion_rate}
							color="success"
							size="sm"
							className="min-w-[140px]"
						>
							<div className="mb-1 flex items-center justify-between text-xs">
								<span className="font-medium text-foreground">
									{p.rectified} / {p.total}
								</span>
								<ProgressBar.Output className="text-muted" />
							</div>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
					);
				},
			},
			{
				header: "最近更新",
				accessorKey: "updated_at",
				cell: ({ row }) => (
					<span className="whitespace-nowrap text-xs text-muted">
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
								isIconOnly
								onPress={() => setEditingForm(f)}
								aria-label="编辑表单"
							>
								<Edit3 className="size-3.5" />
							</Button>
							<Button
								size="sm"
								variant="ghost"
								isIconOnly
								onPress={() => void handleDelete(f)}
								aria-label="删除表单"
							>
								<Trash2 className="size-3.5 text-danger" />
							</Button>
							<Link
								to="/admin/forms/$formId"
								params={{ formId: f.id }}
								className="inline-flex h-8 items-center gap-1 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-foreground transition hover:opacity-90"
							>
								管理
								<ArrowRight className="size-3.5" />
							</Link>
						</div>
					);
				},
			},
		],
		[handleDelete],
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
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<SearchField
						aria-label="搜索表单标题"
						value={query}
						onChange={setQuery}
						className="w-full sm:max-w-xs"
					>
						<SearchField.Group>
							<SearchField.SearchIcon />
							<SearchField.Input placeholder="搜索表单标题..." />
							<SearchField.ClearButton />
						</SearchField.Group>
					</SearchField>

					<Tabs
						selectedKey={statusTab}
						onSelectionChange={(k) => setStatusTab(String(k))}
					>
						<Tabs.ListContainer>
							<Tabs.List aria-label="按表单状态筛选">
								<Tabs.Tab id="all">
									全部
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="open">
									收集中
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="draft">
									草稿
									<Tabs.Indicator />
								</Tabs.Tab>
								<Tabs.Tab id="closed">
									已关闭
									<Tabs.Indicator />
								</Tabs.Tab>
							</Tabs.List>
						</Tabs.ListContainer>
					</Tabs>
				</div>
			}
		>
			{isLoading ? (
				<div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
					<Spinner size="sm" />
					正在加载整改表单...
				</div>
			) : forms.length === 0 ? (
				<Card variant="secondary">
					<Card.Content className="flex flex-col items-center justify-center py-16 text-center">
						<div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-default text-muted">
							<ClipboardList className="size-6" />
						</div>
						<p className="text-base font-medium text-foreground">还没有整改表单</p>
						<p className="mt-1 text-xs text-muted">
							创建一个表单，导入名单与问题后生成统一分享链接发给大家填报
						</p>
						<div className="mt-4">
							<Button variant="primary" size="sm" onPress={() => setCreateOpen(true)}>
								<Plus className="size-4" />
								新建第一个表单
							</Button>
						</div>
					</Card.Content>
				</Card>
			) : (
				<div className="overflow-x-auto rounded-2xl border border-border">
					<table className="w-full border-collapse text-left text-sm">
						<thead>
							{table.getHeaderGroups().map((hg) => (
								<tr key={hg.id} className="border-b border-border bg-default/40">
									{hg.headers.map((header) => (
										<th
											key={header.id}
											className="px-4 py-3 text-xs font-semibold text-muted last:text-right"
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
						<tbody className="divide-y divide-border bg-surface">
							{table.getRowModel().rows.map((row) => (
								<tr key={row.id} className="transition hover:bg-default/30">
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
