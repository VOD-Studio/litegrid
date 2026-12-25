import type { AdminDTO } from "@entities/admin/model/types";
import { useAdminAccounts } from "@features/admin-accounts/api/accounts-api";
import { useMe } from "@features/auth/api/auth-api";
import { useAdminMembersOverview } from "@features/projects/api/members-api";
import {
	useAdminUsers,
	useBatchImportUsers,
	useCreateAdminUser,
	useDeleteAdminUser,
	useImportUsersXlsx,
	useUpdateAdminUser,
} from "@features/projects/api/projects-api";
import { BatchImportMembersModal } from "@features/projects/ui/ProjectModals";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, FileInput, Plus, Search, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/users")({
	component: AdminUsersPage,
});

/**
 * 用户管理中心：
 * - 维护人员账号（姓名、手机号、部门、登录密码），实时展示每位人员的任务与整改进度；
 * - 点击任意人员的「查看看板」即可直达其个人甘特图、任务清单与整改表单；
 * - 超级管理员可查看并管理全系统所有普通用户，直接为任意普通管理员新建或分配普通用户；
 * - 普通管理员仅查看和管理自己创建及名下归属的普通用户。
 */
function AdminUsersPage() {
	const { data: me } = useMe();
	const isSuper = me?.role === "super_admin";

	const { data: users = [], isLoading } = useAdminUsers();
	const { data: overviewResp } = useAdminMembersOverview();
	const { data: adminAccounts = [] } = useAdminAccounts(isSuper);
	const createUser = useCreateAdminUser();
	const updateUser = useUpdateAdminUser();
	const deleteUser = useDeleteAdminUser();
	const batchImport = useBatchImportUsers();
	const importXlsx = useImportUsersXlsx();

	const normalAdmins = useMemo(
		() => adminAccounts.filter((a) => a.role === "admin"),
		[adminAccounts],
	);

	const statsById = useMemo(() => {
		const m = new Map<
			string,
			typeof overviewResp extends { items: (infer T)[] } | undefined ? T : never
		>();
		for (const item of overviewResp?.items ?? []) {
			m.set(item.id, item);
		}
		return m;
	}, [overviewResp]);

	const [q, setQ] = useState("");
	const [deptFilter, setDeptFilter] = useState("all");
	const [adminFilter, setAdminFilter] = useState("all");
	const [formModal, setFormModal] = useState<{ open: boolean; editing: AdminDTO | null }>({
		open: false,
		editing: null,
	});
	const [deleteTarget, setDeleteTarget] = useState<AdminDTO | null>(null);
	const [importOpen, setImportOpen] = useState(false);

	const departments = useMemo(() => {
		const set = new Set<string>();
		for (const u of users) {
			if (u.department?.trim()) set.add(u.department.trim());
		}
		return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
	}, [users]);

	const filtered = useMemo(() => {
		const kw = q.trim().toLowerCase();
		return users.filter((u) => {
			if (deptFilter === "none" && u.department?.trim()) return false;
			if (
				deptFilter !== "all" &&
				deptFilter !== "none" &&
				u.department?.trim() !== deptFilter
			) {
				return false;
			}
			if (isSuper && adminFilter !== "all") {
				const owners = u.managed_admins ?? [];
				if (adminFilter === "unassigned") {
					if (owners.length > 0) return false;
				} else if (!owners.some((a) => a.id === adminFilter)) {
					return false;
				}
			}
			if (!kw) return true;
			const ownerNames = (u.managed_admins ?? []).map((a) => a.display_name).join(" ");
			return [u.display_name, u.username, u.department ?? "", u.phone ?? "", ownerNames].some(
				(s) => s.toLowerCase().includes(kw),
			);
		});
	}, [users, q, deptFilter, adminFilter, isSuper]);

	const existingKeys = useMemo(
		() => new Set(users.map((u) => `${u.display_name}\u0000${u.department ?? ""}`)),
		[users],
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			<header className="shrink-0 border-b border-border bg-white px-4 py-4 md:px-8 md:py-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0">
						<h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
							用户管理
						</h1>
						<p className="mt-1 text-xs text-muted">
							{isSuper
								? "管理全系统普通用户账号、登录手机号与归属管理员，支持为任意普通管理员新建或分配普通用户。"
								: "管理当前管理员账号下的普通用户信息，支持新建、编辑、启停、删除与批量导入。"}
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={() => setImportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
						>
							<FileInput className="size-4" />
							批量导入用户
						</button>
						<button
							type="button"
							onClick={() => setFormModal({ open: true, editing: null })}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							新增用户
						</button>
					</div>
				</div>

				<div className="mt-4 flex flex-wrap items-center gap-2.5">
					<label className="relative block w-full sm:w-64">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
						<input
							type="text"
							value={q}
							onChange={(e) => setQ(e.target.value)}
							placeholder={
								isSuper
									? "搜索姓名、部门、手机号或归属管理员"
									: "搜索姓名、部门或手机号"
							}
							className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs outline-none focus:border-brand"
						/>
					</label>
					<select
						aria-label="按部门筛选"
						value={deptFilter}
						onChange={(e) => setDeptFilter(e.target.value)}
						className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-foreground outline-none focus:border-brand"
					>
						<option value="all">全部部门</option>
						<option value="none">未设部门</option>
						{departments.map((d) => (
							<option key={d} value={d}>
								{d}
							</option>
						))}
					</select>
					{isSuper && normalAdmins.length > 0 && (
						<select
							aria-label="按归属管理员筛选"
							value={adminFilter}
							onChange={(e) => setAdminFilter(e.target.value)}
							className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-foreground outline-none focus:border-brand"
						>
							<option value="all">全部归属管理员</option>
							<option value="unassigned">暂未分配管理员</option>
							{normalAdmins.map((a) => (
								<option key={a.id} value={a.id}>
									{a.display_name}（@{a.username}）
								</option>
							))}
						</select>
					)}
					<span className="num text-xs text-muted">共 {filtered.length} 位用户</span>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="px-4 py-4 md:px-8 md:py-5"
				aria-label="用户列表"
			>
				{/* 移动端卡片列表 */}
				<div className="space-y-2.5 md:hidden">
					{isLoading && (
						<div className="rounded-xl border border-border bg-white py-10 text-center text-xs text-muted">
							正在加载用户列表…
						</div>
					)}
					{!isLoading && filtered.length === 0 && (
						<div className="rounded-xl border border-border bg-white py-12 text-center text-xs text-muted">
							暂无符合条件的用户
						</div>
					)}
					{filtered.map((u) => {
						const st = statsById.get(u.id);
						const owners = u.managed_admins ?? [];
						return (
							<div
								key={u.id}
								className="space-y-2.5 rounded-xl border border-border bg-white p-3.5 text-xs"
							>
								<div className="flex items-start justify-between gap-2">
									<div className="flex min-w-0 items-center gap-2.5">
										<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft font-bold text-brand-deep">
											{u.display_name.slice(0, 1)}
										</span>
										<div className="min-w-0">
											<div className="truncate font-semibold text-foreground">
												{u.display_name}
											</div>
											<div className="mt-0.5 text-[11px] text-muted">
												{u.phone ? (
													<span className="num font-medium text-ink-2">
														{u.phone}
													</span>
												) : (
													<span>未填手机号</span>
												)}
												{u.department ? ` · ${u.department}` : ""}
											</div>
										</div>
									</div>
									<span
										className={
											u.disabled
												? "shrink-0 rounded-md bg-st-rej-soft px-2 py-0.5 text-[11px] font-medium text-st-rej-fg"
												: "shrink-0 rounded-md bg-st-ok-soft px-2 py-0.5 text-[11px] font-medium text-st-ok-fg"
										}
									>
										{u.disabled ? "已禁用" : "正常"}
									</span>
								</div>

								{isSuper && (
									<div className="flex flex-wrap items-center gap-1.5 text-[11px]">
										<span className="text-muted">归属管理员：</span>
										{owners.length === 0 ? (
											<span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
												仅超管可见
											</span>
										) : (
											owners.map((a) => (
												<span
													key={a.id}
													className="rounded border border-border bg-paper px-1.5 py-0.5 font-medium text-ink-2"
												>
													{a.display_name}
												</span>
											))
										)}
									</div>
								)}

								<div className="flex flex-wrap items-center gap-3 rounded-lg bg-paper px-3 py-2 text-[11px] text-muted">
									<span>
										任务{" "}
										<strong className="num text-foreground">
											{st?.task_total ?? 0}
										</strong>
									</span>
									<span>
										均进度{" "}
										<strong className="num text-brand">
											{st?.average_progress ?? 0}%
										</strong>
									</span>
									<span>
										整改{" "}
										<strong className="num text-foreground">
											{st?.rect_rectified ?? 0}/{st?.rect_total ?? 0}
										</strong>
									</span>
								</div>

								<div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
									<Link
										to="/admin/members/$userId"
										params={{ userId: u.id }}
										className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-soft px-2.5 font-semibold whitespace-nowrap text-brand-deep"
									>
										查看看板
										<ArrowRight className="size-3.5" />
									</Link>
									<button
										type="button"
										onClick={() => setFormModal({ open: true, editing: u })}
										className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2"
									>
										编辑
									</button>
									<button
										type="button"
										onClick={async () => {
											try {
												await updateUser.mutateAsync({
													id: u.id,
													disabled: !u.disabled,
												});
												toast.success(
													u.disabled
														? `已启用「${u.display_name}」`
														: `已禁用「${u.display_name}」`,
												);
											} catch (err) {
												toast.error(
													err instanceof Error
														? err.message
														: "更新状态失败",
												);
											}
										}}
										className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-muted"
									>
										{u.disabled ? "启用" : "禁用"}
									</button>
									<button
										type="button"
										aria-label="删除用户"
										onClick={() => setDeleteTarget(u)}
										className="flex size-8 items-center justify-center rounded-lg border border-rose-200 text-st-rej-fg hover:bg-st-rej-soft"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							</div>
						);
					})}
				</div>

				{/* 桌面端表格 */}
				<div className="hidden overflow-hidden rounded-xl border border-border bg-white md:block">
					<div className="overflow-x-auto">
						<table className="w-full border-collapse text-left text-xs">
							<thead>
								<tr className="border-b border-border bg-paper text-muted">
									<th className="px-4 py-2.5 font-semibold">姓名</th>
									<th className="px-3 py-2.5 font-semibold">登录手机号 / 部门</th>
									{isSuper && (
										<th className="px-3 py-2.5 font-semibold">归属管理员</th>
									)}
									<th className="px-3 py-2.5 font-semibold">任务与整改进度</th>
									<th className="px-3 py-2.5 font-semibold">状态</th>
									<th className="px-4 py-2.5 text-right font-semibold">操作</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border">
								{isLoading && (
									<tr>
										<td
											colSpan={isSuper ? 6 : 5}
											className="py-10 text-center text-muted"
										>
											正在加载用户列表…
										</td>
									</tr>
								)}
								{!isLoading && filtered.length === 0 && (
									<tr>
										<td
											colSpan={isSuper ? 6 : 5}
											className="py-12 text-center text-muted"
										>
											暂无符合条件的用户，可点击右上角新增或批量导入
										</td>
									</tr>
								)}
								{filtered.map((u) => {
									const st = statsById.get(u.id);
									const owners = u.managed_admins ?? [];
									return (
										<tr key={u.id} className="hover:bg-paper">
											<td className="px-4 py-2.5">
												<div className="flex items-center gap-2.5">
													<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-xs font-bold text-brand-deep">
														{u.display_name.slice(0, 1)}
													</span>
													<Link
														to="/admin/members/$userId"
														params={{ userId: u.id }}
														className="font-semibold text-foreground hover:text-brand"
													>
														{u.display_name}
													</Link>
												</div>
											</td>
											<td className="px-3 py-2.5 text-muted">
												<div className="num font-medium text-foreground">
													{u.phone || (
														<span className="text-muted">
															未填手机号
														</span>
													)}
												</div>
												{u.department && (
													<div className="text-[11px] text-muted">
														{u.department}
													</div>
												)}
											</td>
											{isSuper && (
												<td className="px-3 py-2.5">
													<div className="flex flex-wrap items-center gap-1">
														{owners.length === 0 ? (
															<span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700">
																仅超管可见
															</span>
														) : (
															owners.map((a) => (
																<span
																	key={a.id}
																	className="rounded border border-border bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-2"
																>
																	{a.display_name}
																</span>
															))
														)}
													</div>
												</td>
											)}
											<td className="px-3 py-2.5">
												<div className="flex flex-wrap items-center gap-2 text-[11.5px]">
													<span className="num font-medium text-foreground">
														{st?.task_total ?? 0} 任务 · 均进度{" "}
														<strong className="text-brand">
															{st?.average_progress ?? 0}%
														</strong>
													</span>
													{(st?.task_risk_count ?? 0) > 0 && (
														<span className="num rounded bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-rose-700">
															{st?.task_risk_count} 预警
														</span>
													)}
													{(st?.rect_total ?? 0) > 0 && (
														<span className="num text-muted">
															整改 {st?.rect_rectified}/
															{st?.rect_total}
														</span>
													)}
												</div>
											</td>
											<td className="px-3 py-2.5 whitespace-nowrap">
												<span
													className={
														u.disabled
															? "rounded-md border border-rose-200 bg-st-rej-soft px-2 py-0.5 font-medium text-st-rej-fg"
															: "rounded-md border border-emerald-200 bg-st-ok-soft px-2 py-0.5 font-medium text-st-ok-fg"
													}
												>
													{u.disabled ? "已禁用" : "正常"}
												</span>
											</td>
											<td className="px-4 py-2.5 text-right whitespace-nowrap">
												<div className="inline-flex items-center gap-1.5">
													<Link
														to="/admin/members/$userId"
														params={{ userId: u.id }}
														className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep hover:bg-indigo-100"
													>
														查看看板
														<ArrowRight className="size-3.5" />
													</Link>
													<button
														type="button"
														onClick={() =>
															setFormModal({ open: true, editing: u })
														}
														className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-ink-2 hover:bg-paper-2"
													>
														修改信息
													</button>
													<button
														type="button"
														onClick={async () => {
															try {
																await updateUser.mutateAsync({
																	id: u.id,
																	disabled: !u.disabled,
																});
																toast.success(
																	u.disabled
																		? `已启用「${u.display_name}」`
																		: `已禁用「${u.display_name}」`,
																);
															} catch (err) {
																toast.error(
																	err instanceof Error
																		? err.message
																		: "更新状态失败",
																);
															}
														}}
														className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-muted hover:bg-paper-2"
													>
														{u.disabled ? "启用" : "禁用"}
													</button>
													<button
														type="button"
														aria-label="删除用户"
														onClick={() => setDeleteTarget(u)}
														className="rounded-md p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
													>
														<Trash2 className="size-3.5" />
													</button>
												</div>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</div>
			</ScrollArea>

			<ConfirmDialog
				open={Boolean(deleteTarget)}
				onClose={() => setDeleteTarget(null)}
				title="确认删除用户"
				description="删除后将彻底移除该用户账号及名下工作任务（如需保留任务请先转派）；若该用户同时归属其他管理员，则仅从您的管理列表中移出。"
				body={
					deleteTarget
						? `确定删除普通用户「${deleteTarget.display_name}」${deleteTarget.department ? `（${deleteTarget.department}）` : ""}吗？`
						: undefined
				}
				pending={deleteUser.isPending}
				onConfirm={async () => {
					if (!deleteTarget) return;
					const target = deleteTarget;
					try {
						await deleteUser.mutateAsync(target.id);
						setDeleteTarget(null);
						toast.success(`已删除用户「${target.display_name}」`);
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "删除用户失败");
					}
				}}
			/>

			<UserFormModal
				open={formModal.open}
				editing={formModal.editing}
				isSuper={isSuper}
				normalAdmins={normalAdmins}
				submitting={createUser.isPending || updateUser.isPending}
				onClose={() => setFormModal({ open: false, editing: null })}
				onSubmit={async (vals) => {
					try {
						if (formModal.editing) {
							await updateUser.mutateAsync({
								id: formModal.editing.id,
								display_name: vals.display_name,
								department: vals.department,
								phone: vals.phone,
								pin_code: vals.pin_code || undefined,
								new_password: vals.password || undefined,
								...(isSuper ? { set_admins: true, admin_ids: vals.admin_ids } : {}),
							});
							toast.success("用户信息已更新");
						} else {
							const created = await createUser.mutateAsync({
								display_name: vals.display_name,
								department: vals.department,
								phone: vals.phone,
								pin_code: vals.pin_code || undefined,
								password: vals.password || undefined,
								...(isSuper && vals.admin_ids.length > 0
									? { admin_ids: vals.admin_ids }
									: {}),
							});
							toast.success(
								created.reused
									? `已将系统已有用户「${created.display_name}」加入您的管理列表`
									: `已新增用户「${created.display_name}」`,
							);
						}
						setFormModal({ open: false, editing: null });
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "保存失败");
					}
				}}
			/>

			<BatchImportMembersModal
				open={importOpen}
				onClose={() => setImportOpen(false)}
				title="批量导入系统普通用户"
				existingKeys={existingKeys}
				submitting={batchImport.isPending || importXlsx.isPending}
				onImportText={async (raw) => {
					const res = await batchImport.mutateAsync(raw);
					toast.success(
						`已导入 ${res.created.length} 位用户${res.skipped ? `（跳过重复 ${res.skipped} 位）` : ""}`,
					);
					setImportOpen(false);
				}}
				onImportXlsx={async (file) => {
					const res = await importXlsx.mutateAsync(file);
					toast.success(
						`已从 Excel 导入 ${res.created.length} 位用户${res.skipped ? `（跳过 ${res.skipped} 位）` : ""}`,
					);
					setImportOpen(false);
				}}
			/>
		</div>
	);
}

function UserFormModal({
	open,
	editing,
	isSuper,
	normalAdmins,
	submitting,
	onClose,
	onSubmit,
}: {
	open: boolean;
	editing: AdminDTO | null;
	isSuper: boolean;
	normalAdmins: AdminDTO[];
	submitting: boolean;
	onClose: () => void;
	onSubmit: (v: {
		display_name: string;
		department: string;
		phone: string;
		pin_code: string;
		password: string;
		admin_ids: string[];
	}) => Promise<void>;
}) {
	const [displayName, setDisplayName] = useState("");
	const [department, setDepartment] = useState("");
	const [phone, setPhone] = useState("");
	const [pinCode, setPinCode] = useState("");
	const [password, setPassword] = useState("");
	const [adminIds, setAdminIds] = useState<string[]>([]);

	useEffect(() => {
		if (!open) return;
		setDisplayName(editing?.display_name ?? "");
		setDepartment(editing?.department ?? "");
		setPhone(editing?.phone ?? "");
		setPinCode("");
		setPassword("");
		setAdminIds((editing?.managed_admins ?? []).map((a) => a.id));
	}, [open, editing]);

	const toggleAdmin = (id: string) =>
		setAdminIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		void onSubmit({
			display_name: displayName.trim(),
			department: department.trim(),
			phone: phone.trim(),
			pin_code: pinCode.trim(),
			password: password.trim(),
			admin_ids: adminIds,
		});
	};

	const inputCls =
		"h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand";

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={editing ? "修改用户信息" : "新增普通用户"}
			side="center"
			width={460}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 className="font-display text-base font-bold">
					{editing ? "修改普通用户信息" : "新增普通用户"}
				</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-lg border border-border text-muted hover:bg-paper-2"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={handleSubmit} className="space-y-3.5 p-5 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold">姓名 *</span>
					<input
						type="text"
						required
						value={displayName}
						onChange={(e) => setDisplayName(e.target.value)}
						placeholder="例如：张伟（同名请加后缀区分）"
						className={inputCls}
					/>
				</label>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label className="block space-y-1">
						<span className="font-semibold">手机号（个人看板登录）</span>
						<input
							type="text"
							value={phone}
							onChange={(e) => setPhone(e.target.value)}
							placeholder="例如：13800138000"
							className={`num ${inputCls}`}
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">部门 / 岗位</span>
						<input
							type="text"
							value={department}
							onChange={(e) => setDepartment(e.target.value)}
							placeholder="例如：弱电工程组"
							className={inputCls}
						/>
					</label>
				</div>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label className="block space-y-1">
						<span className="font-semibold">
							{editing ? "重置登录密码（留空不改）" : "初始密码（默认 123456）"}
						</span>
						<input
							type="password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="至少 6 位"
							className={inputCls}
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">扫码防误点 PIN（选填）</span>
						<input
							type="text"
							value={pinCode}
							onChange={(e) => setPinCode(e.target.value)}
							placeholder="如 4 位数字"
							className={`num ${inputCls}`}
						/>
					</label>
				</div>

				{isSuper && normalAdmins.length > 0 && (
					<div className="space-y-1.5">
						<span className="block font-semibold text-foreground">
							归属普通管理员（选填，可多选）
						</span>
						<div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-paper p-2">
							{normalAdmins.map((a) => {
								const checked = adminIds.includes(a.id);
								return (
									<label
										key={a.id}
										className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-white"
									>
										<input
											type="checkbox"
											checked={checked}
											onChange={() => toggleAdmin(a.id)}
											className="size-3.5 rounded accent-brand"
										/>
										<span className="font-medium text-foreground">
											{a.display_name}
										</span>
										<span className="font-mono text-[11px] text-muted">
											@{a.username}
										</span>
									</label>
								);
							})}
						</div>
						<p className="text-[11px] text-muted">
							勾选后，对应普通管理员即可在其「用户管理」与「人员列表」中查看并管理该用户。
						</p>
					</div>
				)}

				<p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-muted">
					普通用户使用「手机号 +
					密码」登录个人看板，并与扫码/分享链接中的任务按姓名自动关联（姓名不可重复）。
				</p>
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "保存中…" : "保存"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}
