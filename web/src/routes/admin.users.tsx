import type { AdminDTO } from "@entities/admin/model/types";
import { useMe } from "@features/auth/api/auth-api";
import {
	useAdminProjects,
	useAdminUsers,
	useBatchImportUsers,
	useCreateAdminUser,
	useDeleteAdminUser,
	useImportUsersXlsx,
	useSetUserProjects,
	useUpdateAdminUser,
} from "@features/projects/api/projects-api";
import { ProjectScopeModal } from "@features/projects/ui/ProjectActionModals";
import { BatchImportMembersModal } from "@features/projects/ui/ProjectModals";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute } from "@tanstack/react-router";
import { FileInput, FolderKanban, Plus, Search, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/users")({
	component: AdminUsersPage,
});

/**
 * 用户管理中心：
 * - 以项目为纽带组织和连接普通用户，支持查看/配置每位用户参与的多个项目，并按参与项目筛选；
 * - 管理员可新增/修改普通用户及配置其项目参与关系；禁用或删除全局账号仅限超级管理员操作；
 * - 批量导入使用准确的向内进入图标（FileInput），移动端自动切换为卡片式排版。
 */
function AdminUsersPage() {
	const { data: me } = useMe();
	const isSuper = me?.role === "super_admin";

	const { data: users = [], isLoading } = useAdminUsers();
	const { data: projects = [] } = useAdminProjects("");
	const createUser = useCreateAdminUser();
	const updateUser = useUpdateAdminUser();
	const deleteUser = useDeleteAdminUser();
	const batchImport = useBatchImportUsers();
	const importXlsx = useImportUsersXlsx();
	const setUserProjects = useSetUserProjects();

	const [q, setQ] = useState("");
	const [projectFilter, setProjectFilter] = useState("all");
	const [formModal, setFormModal] = useState<{ open: boolean; editing: AdminDTO | null }>({
		open: false,
		editing: null,
	});
	const [projectModalUser, setProjectModalUser] = useState<AdminDTO | null>(null);
	const [importOpen, setImportOpen] = useState(false);

	const filtered = useMemo(() => {
		const kw = q.trim().toLowerCase();
		return users.filter((u) => {
			if (projectFilter === "none" && (u.projects?.length ?? 0) > 0) return false;
			if (
				projectFilter !== "all" &&
				projectFilter !== "none" &&
				!(u.projects ?? []).some((p) => p.id === projectFilter)
			) {
				return false;
			}
			if (!kw) return true;
			return [u.display_name, u.username, u.department ?? "", u.phone ?? ""].some((s) =>
				s.toLowerCase().includes(kw),
			);
		});
	}, [users, q, projectFilter]);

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
							维护系统普通用户账号及多项目参与关系；用户加入项目后即可参与对应项目的任务推进与验收整改。
							{!isSuper && "（全局禁用/删除账号仅限超级管理员）"}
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
							placeholder="搜索姓名、部门、账号或手机号"
							className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs outline-none focus:border-brand"
						/>
					</label>
					<select
						aria-label="按参与项目筛选"
						value={projectFilter}
						onChange={(e) => setProjectFilter(e.target.value)}
						className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-foreground outline-none focus:border-brand"
					>
						<option value="all">全部项目成员</option>
						<option value="none">未加入任何项目</option>
						{projects.map((p) => (
							<option key={p.id} value={p.id}>
								{p.title}
							</option>
						))}
					</select>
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
					{filtered.map((u) => (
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
											<span className="ml-1.5 font-mono text-[11px] font-normal text-muted">
												@{u.username}
											</span>
										</div>
										<div className="mt-0.5 text-[11px] text-muted">
											{u.department || "未设部门"}
											{u.phone ? ` · ${u.phone}` : ""}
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

							<div className="flex flex-wrap items-center gap-1">
								{(u.projects?.length ?? 0) === 0 ? (
									<span className="text-[11px] text-muted">尚未加入项目</span>
								) : (
									(u.projects ?? []).map((p) => (
										<span
											key={p.id}
											className="rounded border border-indigo-200 bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand-deep"
										>
											{p.title}
										</span>
									))
								)}
							</div>

							<div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
								<button
									type="button"
									onClick={() => setProjectModalUser(u)}
									className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-soft px-2.5 font-semibold whitespace-nowrap text-brand-deep"
								>
									<FolderKanban className="size-3.5" />
									配置项目
								</button>
								<button
									type="button"
									onClick={() => setFormModal({ open: true, editing: u })}
									className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2"
								>
									编辑
								</button>
								{isSuper && (
									<>
										<button
											type="button"
											onClick={async () => {
												await updateUser.mutateAsync({
													id: u.id,
													disabled: !u.disabled,
												});
												toast.success(
													u.disabled
														? `已启用「${u.display_name}」`
														: `已禁用「${u.display_name}」`,
												);
											}}
											className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-muted"
										>
											{u.disabled ? "启用" : "禁用"}
										</button>
										<button
											type="button"
											aria-label="删除用户"
											onClick={async () => {
												if (
													!window.confirm(
														`确定删除用户「${u.display_name}」吗？`,
													)
												)
													return;
												await deleteUser.mutateAsync(u.id);
												toast.success(`已删除用户「${u.display_name}」`);
											}}
											className="flex size-8 items-center justify-center rounded-lg border border-rose-200 text-st-rej-fg"
										>
											<Trash2 className="size-3.5" />
										</button>
									</>
								)}
							</div>
						</div>
					))}
				</div>

				{/* 桌面端表格 */}
				<div className="hidden overflow-hidden rounded-xl border border-border bg-white md:block">
					<div className="overflow-x-auto">
						<table className="w-full border-collapse text-left text-xs">
							<thead>
								<tr className="border-b border-border bg-paper text-muted">
									<th className="px-4 py-2.5 font-semibold">姓名 / 账号</th>
									<th className="px-3 py-2.5 font-semibold">部门 / 电话</th>
									<th className="px-3 py-2.5 font-semibold">参与项目</th>
									<th className="px-3 py-2.5 font-semibold">状态</th>
									<th className="px-4 py-2.5 text-right font-semibold">操作</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border">
								{isLoading && (
									<tr>
										<td colSpan={5} className="py-10 text-center text-muted">
											正在加载用户列表…
										</td>
									</tr>
								)}
								{!isLoading && filtered.length === 0 && (
									<tr>
										<td colSpan={5} className="py-12 text-center text-muted">
											暂无符合条件的用户，可点击右上角新增或批量导入
										</td>
									</tr>
								)}
								{filtered.map((u) => (
									<tr key={u.id} className="hover:bg-paper">
										<td className="px-4 py-2.5">
											<div className="flex items-center gap-2.5">
												<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-xs font-bold text-brand-deep">
													{u.display_name.slice(0, 1)}
												</span>
												<div>
													<div className="font-semibold text-foreground">
														{u.display_name}
													</div>
													<div className="font-mono text-[11px] text-muted">
														@{u.username}
													</div>
												</div>
											</div>
										</td>
										<td className="px-3 py-2.5 text-muted">
											<div>{u.department || "—"}</div>
											{u.phone && (
												<div className="num text-[11px]">{u.phone}</div>
											)}
										</td>
										<td className="px-3 py-2.5">
											<div className="flex max-w-xs flex-wrap gap-1">
												{(u.projects?.length ?? 0) === 0 ? (
													<span className="text-muted">暂未分配项目</span>
												) : (
													(u.projects ?? []).map((p) => (
														<span
															key={p.id}
															className="rounded border border-indigo-200 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-deep"
														>
															{p.title}
														</span>
													))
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
												<button
													type="button"
													onClick={() => setProjectModalUser(u)}
													className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep hover:bg-indigo-100"
												>
													<FolderKanban className="size-3.5" />
													配置项目
												</button>
												<button
													type="button"
													onClick={() =>
														setFormModal({ open: true, editing: u })
													}
													className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-ink-2 hover:bg-paper-2"
												>
													修改信息
												</button>
												{isSuper && (
													<>
														<button
															type="button"
															onClick={async () => {
																await updateUser.mutateAsync({
																	id: u.id,
																	disabled: !u.disabled,
																});
																toast.success(
																	u.disabled
																		? `已启用「${u.display_name}」`
																		: `已禁用「${u.display_name}」`,
																);
															}}
															className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-muted hover:bg-paper-2"
														>
															{u.disabled ? "启用" : "禁用"}
														</button>
														<button
															type="button"
															aria-label="删除用户"
															onClick={async () => {
																if (
																	!window.confirm(
																		`确定删除用户「${u.display_name}」吗？`,
																	)
																)
																	return;
																await deleteUser.mutateAsync(u.id);
																toast.success(
																	`已删除用户「${u.display_name}」`,
																);
															}}
															className="rounded-md p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
														>
															<Trash2 className="size-3.5" />
														</button>
													</>
												)}
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			</ScrollArea>

			<UserFormModal
				open={formModal.open}
				editing={formModal.editing}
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
							});
							toast.success("用户信息已更新");
						} else {
							await createUser.mutateAsync(vals);
							toast.success(`已新增用户「${vals.display_name}」`);
						}
						setFormModal({ open: false, editing: null });
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "保存失败");
					}
				}}
			/>

			<ProjectScopeModal
				open={Boolean(projectModalUser)}
				onClose={() => setProjectModalUser(null)}
				title={`配置「${projectModalUser?.display_name ?? ""}」参与的项目`}
				description="勾选后该用户将自动加入对应项目，参与该项目的任务推进与验收整改。"
				projects={projects}
				initialSelectedIds={(projectModalUser?.projects ?? []).map((p) => p.id)}
				submitting={setUserProjects.isPending}
				onSave={async (projectIds) => {
					if (!projectModalUser) return;
					await setUserProjects.mutateAsync({
						userId: projectModalUser.id,
						project_ids: projectIds,
					});
					toast.success(`已更新「${projectModalUser.display_name}」的项目参与列表`);
					setProjectModalUser(null);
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
	submitting,
	onClose,
	onSubmit,
}: {
	open: boolean;
	editing: AdminDTO | null;
	submitting: boolean;
	onClose: () => void;
	onSubmit: (v: {
		username: string;
		display_name: string;
		department: string;
		phone: string;
		pin_code: string;
		password: string;
	}) => Promise<void>;
}) {
	const [username, setUsername] = useState("");
	const [displayName, setDisplayName] = useState("");
	const [department, setDepartment] = useState("");
	const [phone, setPhone] = useState("");
	const [pinCode, setPinCode] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		if (!open) return;
		setUsername(editing?.username ?? "");
		setDisplayName(editing?.display_name ?? "");
		setDepartment(editing?.department ?? "");
		setPhone(editing?.phone ?? "");
		setPinCode("");
		setPassword("");
	}, [open, editing]);

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		void onSubmit({
			username: username.trim(),
			display_name: displayName.trim(),
			department: department.trim(),
			phone: phone.trim(),
			pin_code: pinCode.trim(),
			password: password.trim(),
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
			width={440}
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
						className={inputCls}
					/>
				</label>
				{!editing && (
					<label className="block space-y-1">
						<span className="font-semibold">登录用户名 *</span>
						<input
							type="text"
							required
							value={username}
							onChange={(e) => setUsername(e.target.value)}
							placeholder="例如：linchen"
							className={inputCls}
						/>
					</label>
				)}
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label className="block space-y-1">
						<span className="font-semibold">部门 / 岗位</span>
						<input
							type="text"
							value={department}
							onChange={(e) => setDepartment(e.target.value)}
							className={inputCls}
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">联系电话</span>
						<input
							type="text"
							value={phone}
							onChange={(e) => setPhone(e.target.value)}
							className={`num ${inputCls}`}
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
