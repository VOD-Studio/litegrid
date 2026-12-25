import type { AdminDTO } from "@entities/admin/model/types";
import {
	useAdminAccounts,
	useCreateAccount,
	useDeleteAccount,
	useUpdateAccount,
} from "@features/admin-accounts/api/accounts-api";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/auth-api";
import { useSetAccountMembers } from "@features/projects/api/members-api";
import { useAdminUsers, useCreateAdminUser } from "@features/projects/api/projects-api";
import { ProjectScopeModal } from "@features/projects/ui/ProjectActionModals";
import { cn } from "@shared/lib/cn";
import { formatDateTime } from "@shared/lib/date";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { DialogShell } from "@shared/ui/DialogShell";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute } from "@tanstack/react-router";
import {
	KeyRound,
	Pencil,
	Plus,
	ShieldCheck,
	Trash2,
	UserCheck,
	UserPlus,
	Users,
	UserX,
	X,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/accounts")({
	component: AdminAccountsPage,
});

/**
 * 超级管理员专属：管理员角色与负责人员范围配置中心。
 * - 超级管理员可查看全系统人员与整改表单并管理所有管理员账号；
 * - 超级管理员可为任意普通管理员直接新建普通用户或分配已有普通用户；
 * - 普通管理员仅负责管理其授权范围内（含自建）的人员及其任务与关联整改表单。
 */
function AdminAccountsPage() {
	const { data: me } = useMe();
	const isSuperAdmin = me?.role === "super_admin";
	const { data: accounts = [], isLoading } = useAdminAccounts(isSuperAdmin);
	const { data: allMembers = [] } = useAdminUsers();
	const createAccount = useCreateAccount();
	const updateAccount = useUpdateAccount();
	const setAccountMembers = useSetAccountMembers();
	const deleteAccount = useDeleteAccount();
	const createUser = useCreateAdminUser();

	const memberOptions = useMemo(
		() =>
			allMembers
				.filter((u) => !u.disabled)
				.map((u) => ({
					id: u.id,
					title: u.department ? `${u.display_name}（${u.department}）` : u.display_name,
				})),
		[allMembers],
	);

	const [formModal, setFormModal] = useState<{ open: boolean; editing: AdminDTO | null }>({
		open: false,
		editing: null,
	});
	const [scopeTarget, setScopeTarget] = useState<AdminDTO | null>(null);
	const [createMemberFor, setCreateMemberFor] = useState<AdminDTO | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<AdminDTO | null>(null);

	if (!isSuperAdmin) {
		return (
			<PageShell title="管理员管理">
				<div className="rounded-xl border border-border bg-white py-16 text-center text-sm text-muted">
					仅超级管理员可查看和管理管理员角色及人员管理范围。
				</div>
			</PageShell>
		);
	}

	const handleResetPassword = async (acc: AdminDTO) => {
		const next = window.prompt(`为管理员「${acc.display_name}」输入新密码（至少 6 位）：`);
		if (!next) return;
		if (next.length < 6) {
			toast.error("密码至少 6 位");
			return;
		}
		try {
			await updateAccount.mutateAsync({ id: acc.id, new_password: next });
			toast.success("已重置密码并强制旧会话下线");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "重置失败");
		}
	};

	return (
		<PageShell
			title="管理员管理"
			description="超级管理员拥有全部人员与系统管理权限；可新建普通管理员，并直接为普通管理员新建或分配普通用户。"
			action={
				<button
					type="button"
					onClick={() => setFormModal({ open: true, editing: null })}
					className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
				>
					<Plus className="size-4" />
					新建管理员
				</button>
			}
		>
			{isLoading ? (
				<LoadingRegion label="正在加载管理员">
					<SkeletonRows count={3} avatar rowClassName="h-16" />
				</LoadingRegion>
			) : (
				<div className="overflow-hidden rounded-xl border border-border bg-white">
					<div className="divide-y divide-border">
						{accounts.map((acc) => {
							const isTargetSuper = acc.role === "super_admin";
							const isSelf = acc.id === me?.id;
							const managedMembers = acc.managed_members ?? [];
							return (
								<div
									key={acc.id}
									className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between"
								>
									<div className="min-w-0 space-y-1.5">
										<div className="flex flex-wrap items-center gap-2">
											<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
												{acc.display_name.slice(0, 1).toUpperCase()}
											</span>
											<span className="font-semibold text-foreground">
												{acc.display_name}
											</span>
											<span className="font-mono text-xs text-muted">
												@{acc.username}
											</span>
											<span
												className={cn(
													"inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
													isTargetSuper
														? "border-indigo-200 bg-brand-soft text-brand-deep"
														: "border-border bg-paper text-ink-2",
												)}
											>
												{isTargetSuper && (
													<ShieldCheck className="size-3" />
												)}
												{isTargetSuper ? "超级管理员" : "普通管理员"}
											</span>
											{isSelf && (
												<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-muted">
													当前账号
												</span>
											)}
											{acc.disabled && (
												<span className="rounded-md border border-rose-200 bg-st-rej-soft px-2 py-0.5 text-[11px] font-semibold text-st-rej-fg">
													已禁用
												</span>
											)}
										</div>

										{/* 负责人员范围展示 */}
										<div className="flex flex-wrap items-center gap-1.5 pl-9 text-xs">
											<span className="text-muted">负责人员：</span>
											{isTargetSuper ? (
												<span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
													全部人员与系统管理员权限
												</span>
											) : managedMembers.length === 0 ? (
												<span className="text-[11px] text-amber-700">
													暂未分配负责人员（仅可管理其自建人员）
												</span>
											) : (
												managedMembers.map((m) => (
													<span
														key={m.id}
														className="rounded border border-border bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-2"
													>
														{m.display_name}
														{m.department ? `（${m.department}）` : ""}
													</span>
												))
											)}
										</div>

										<p className="pl-9 text-[11px] text-muted">
											{acc.department ? `${acc.department} · ` : ""}
											创建于 {formatDateTime(acc.created_at)}
										</p>
									</div>

									<div className="flex flex-wrap items-center gap-1.5 pl-9 lg:shrink-0 lg:pl-0">
										{!isTargetSuper && (
											<>
												<button
													type="button"
													onClick={() => setCreateMemberFor(acc)}
													className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand px-2.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-brand-deep"
												>
													<UserPlus className="size-3.5" />
													新建普通用户
												</button>
												<button
													type="button"
													onClick={() => setScopeTarget(acc)}
													className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-soft px-2.5 text-xs font-semibold whitespace-nowrap text-brand-deep hover:bg-indigo-100"
												>
													<Users className="size-3.5" />
													分配人员
												</button>
											</>
										)}
										<button
											type="button"
											onClick={() =>
												setFormModal({ open: true, editing: acc })
											}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
										>
											<Pencil className="size-3.5" />
											编辑
										</button>
										<button
											type="button"
											onClick={() => void handleResetPassword(acc)}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
										>
											<KeyRound className="size-3.5" />
											重置密码
										</button>
										{!isSelf && (
											<>
												<button
													type="button"
													onClick={async () => {
														try {
															await updateAccount.mutateAsync({
																id: acc.id,
																disabled: !acc.disabled,
															});
															toast.success(
																acc.disabled
																	? "已启用管理员账号"
																	: "已禁用管理员账号并下线旧会话",
															);
														} catch (err) {
															toast.error(
																err instanceof Error
																	? err.message
																	: "操作失败",
															);
														}
													}}
													className={cn(
														"inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap",
														acc.disabled
															? "border-emerald-200 bg-st-ok-soft text-st-ok-fg"
															: "border-rose-200 bg-st-rej-soft text-st-rej-fg",
													)}
												>
													{acc.disabled ? (
														<>
															<UserCheck className="size-3.5" />
															启用
														</>
													) : (
														<>
															<UserX className="size-3.5" />
															禁用
														</>
													)}
												</button>
												<button
													type="button"
													aria-label="删除管理员"
													onClick={() => setDeleteTarget(acc)}
													className="flex size-8 items-center justify-center rounded-lg border border-rose-200 text-st-rej-fg hover:bg-st-rej-soft"
												>
													<Trash2 className="size-3.5" />
												</button>
											</>
										)}
									</div>
								</div>
							);
						})}
					</div>
				</div>
			)}

			<AdminAccountFormModal
				open={formModal.open}
				editing={formModal.editing}
				isSelf={formModal.editing?.id === me?.id}
				allMembers={memberOptions}
				submitting={createAccount.isPending || updateAccount.isPending}
				onClose={() => setFormModal({ open: false, editing: null })}
				onSubmit={async (vals) => {
					try {
						if (formModal.editing) {
							await updateAccount.mutateAsync({
								id: formModal.editing.id,
								display_name: vals.display_name,
								department: vals.department,
								phone: vals.phone,
								role: formModal.editing.id === me?.id ? undefined : vals.role,
								set_members: vals.role === "admin",
								member_ids: vals.role === "admin" ? vals.member_ids : [],
							});
							toast.success("管理员信息已更新");
						} else {
							await createAccount.mutateAsync({
								username: vals.username,
								display_name: vals.display_name,
								department: vals.department,
								phone: vals.phone,
								password: vals.password,
								role: vals.role,
								member_ids: vals.role === "admin" ? vals.member_ids : [],
							});
							toast.success(`已创建管理员「${vals.display_name || vals.username}」`);
						}
						setFormModal({ open: false, editing: null });
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "保存失败");
					}
				}}
			/>

			<ProjectScopeModal
				open={Boolean(scopeTarget)}
				onClose={() => setScopeTarget(null)}
				title={`为「${scopeTarget?.display_name ?? ""}」分配负责人员`}
				description="勾选后的人员及其名下的任务、关联整改表单与统计报表均纳入该管理员管理范围。"
				projects={memberOptions}
				initialSelectedIds={(scopeTarget?.managed_members ?? []).map((m) => m.id)}
				submitting={setAccountMembers.isPending}
				onSave={async (memberIds) => {
					if (!scopeTarget) return;
					await setAccountMembers.mutateAsync({
						adminId: scopeTarget.id,
						member_ids: memberIds,
					});
					toast.success(`已更新「${scopeTarget.display_name}」负责的人员范围`);
					setScopeTarget(null);
				}}
			/>

			<CreateMemberForAdminModal
				admin={createMemberFor}
				submitting={createUser.isPending}
				onClose={() => setCreateMemberFor(null)}
				onSubmit={async (payload) => {
					if (!createMemberFor) return;
					try {
						const created = await createUser.mutateAsync({
							...payload,
							admin_ids: [createMemberFor.id],
						});
						toast.success(
							`已为「${createMemberFor.display_name}」新建普通用户「${created.display_name}」`,
						);
						setCreateMemberFor(null);
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "创建失败");
					}
				}}
			/>

			<ConfirmDialog
				open={Boolean(deleteTarget)}
				onClose={() => setDeleteTarget(null)}
				title="确认删除管理员"
				description="删除后该管理员账号将被移除且会话立即下线，其名下历史表单将自动转交超级管理员。"
				body={
					deleteTarget
						? `确定删除管理员「${deleteTarget.display_name}」（@${deleteTarget.username}）吗？`
						: undefined
				}
				pending={deleteAccount.isPending}
				onConfirm={async () => {
					if (!deleteTarget) return;
					const target = deleteTarget;
					try {
						await deleteAccount.mutateAsync(target.id);
						setDeleteTarget(null);
						toast.success(`已删除管理员「${target.display_name}」`);
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "删除失败");
					}
				}}
			/>
		</PageShell>
	);
}

function CreateMemberForAdminModal({
	admin,
	submitting,
	onClose,
	onSubmit,
}: {
	admin: AdminDTO | null;
	submitting: boolean;
	onClose: () => void;
	onSubmit: (v: {
		display_name: string;
		phone?: string;
		department?: string;
		password?: string;
	}) => Promise<void>;
}) {
	const [name, setName] = useState("");
	const [phone, setPhone] = useState("");
	const [dept, setDept] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		if (!admin) return;
		setName("");
		setPhone("");
		setDept("");
		setPassword("");
	}, [admin]);

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		if (!name.trim()) {
			toast.error("请输入用户姓名");
			return;
		}
		void onSubmit({
			display_name: name.trim(),
			phone: phone.trim() || undefined,
			department: dept.trim() || undefined,
			password: password.trim() || undefined,
		});
	};

	return (
		<DialogShell
			open={Boolean(admin)}
			onClose={onClose}
			title={admin ? `为「${admin.display_name}」新建普通用户` : "新建普通用户"}
			description="创建后将自动归属该管理员，该管理员登录即可在「用户管理」与「人员列表」中查看和管理。"
			size="sm"
		>
			<form onSubmit={handleSubmit} className="space-y-3.5 px-1 pb-2 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold text-foreground">姓名 *</span>
					<input
						type="text"
						required
						value={name}
						onChange={(e) => setName(e.target.value)}
						placeholder="例如：张伟"
						className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand"
					/>
				</label>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label className="block space-y-1">
						<span className="font-semibold text-foreground">手机号</span>
						<input
							type="text"
							value={phone}
							onChange={(e) => setPhone(e.target.value)}
							placeholder="用于手机号登录（选填）"
							className="num h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold text-foreground">部门 / 岗位</span>
						<input
							type="text"
							value={dept}
							onChange={(e) => setDept(e.target.value)}
							placeholder="例如：研发一组"
							className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand"
						/>
					</label>
				</div>
				<label className="block space-y-1">
					<span className="font-semibold text-foreground">初始登录密码</span>
					<input
						type="text"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						placeholder="留空默认 123456"
						className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand"
					/>
				</label>
				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 font-medium text-foreground hover:bg-paper"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "创建中…" : "确认创建"}
					</button>
				</div>
			</form>
		</DialogShell>
	);
}

function AdminAccountFormModal({
	open,
	editing,
	isSelf,
	allMembers,
	submitting,
	onClose,
	onSubmit,
}: {
	open: boolean;
	editing: AdminDTO | null;
	isSelf: boolean;
	allMembers: { id: string; title: string }[];
	submitting: boolean;
	onClose: () => void;
	onSubmit: (v: {
		username: string;
		display_name: string;
		department: string;
		phone: string;
		password: string;
		role: "admin" | "super_admin";
		member_ids: string[];
	}) => Promise<void>;
}) {
	const [username, setUsername] = useState("");
	const [displayName, setDisplayName] = useState("");
	const [department, setDepartment] = useState("");
	const [phone, setPhone] = useState("");
	const [password, setPassword] = useState("");
	const [role, setRole] = useState<"admin" | "super_admin">("admin");
	const [memberIds, setMemberIds] = useState<string[]>([]);

	useEffect(() => {
		if (!open) return;
		setUsername(editing?.username ?? "");
		setDisplayName(editing?.display_name ?? "");
		setDepartment(editing?.department ?? "");
		setPhone(editing?.phone ?? "");
		setPassword("");
		setRole(editing?.role === "super_admin" ? "super_admin" : "admin");
		setMemberIds((editing?.managed_members ?? []).map((m) => m.id));
	}, [open, editing]);

	const toggleMember = (id: string) =>
		setMemberIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		void onSubmit({
			username: username.trim(),
			display_name: displayName.trim(),
			department: department.trim(),
			phone: phone.trim(),
			password: password.trim(),
			role,
			member_ids: memberIds,
		});
	};

	const inputCls =
		"h-9 w-full rounded-lg border border-slate-300 bg-white px-3 outline-none focus:border-brand";

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={editing ? "编辑管理员" : "新建管理员"}
			side="center"
			width={480}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 className="font-display text-base font-bold">
					{editing ? "编辑管理员账号与权限" : "新建管理员账号"}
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
				{!editing && (
					<label className="block space-y-1">
						<span className="font-semibold">登录用户名 *</span>
						<input
							type="text"
							required
							minLength={2}
							value={username}
							onChange={(e) => setUsername(e.target.value)}
							placeholder="例如：pm_zhang"
							className={inputCls}
						/>
					</label>
				)}
				<label className="block space-y-1">
					<span className="font-semibold">展示名称 *</span>
					<input
						type="text"
						required
						value={displayName}
						onChange={(e) => setDisplayName(e.target.value)}
						placeholder="例如：张经理"
						className={inputCls}
					/>
				</label>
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
				{!editing && (
					<label className="block space-y-1">
						<span className="font-semibold">初始密码（至少 6 位）*</span>
						<input
							type="password"
							required
							minLength={6}
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							className={inputCls}
						/>
					</label>
				)}

				<div className="space-y-1.5">
					<span className="font-semibold">管理员角色</span>
					<div className="grid grid-cols-2 gap-2">
						{(
							[
								["admin", "普通管理员", "仅管理分配范围内的人员与整改单"],
								["super_admin", "超级管理员", "拥有全部人员与系统管理员权限"],
							] as const
						).map(([val, lbl, hint]) => (
							<button
								key={val}
								type="button"
								disabled={isSelf}
								onClick={() => setRole(val)}
								className={cn(
									"rounded-lg border p-2.5 text-left transition-colors disabled:opacity-60",
									role === val
										? "border-brand bg-brand-soft/60 text-brand-deep"
										: "border-border bg-white text-ink-2 hover:bg-paper",
								)}
							>
								<div className="font-semibold">{lbl}</div>
								<div className="mt-0.5 text-[11px] text-muted">{hint}</div>
							</button>
						))}
					</div>
				</div>

				{role === "admin" && allMembers.length > 0 && (
					<div className="space-y-1.5">
						<span className="font-semibold">
							负责的人员范围（已选 {memberIds.length} 人）
						</span>
						<div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-border bg-paper p-2">
							{allMembers.map((m) => {
								const checked = memberIds.includes(m.id);
								return (
									<label
										key={m.id}
										className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-white"
									>
										<input
											type="checkbox"
											checked={checked}
											onChange={() => toggleMember(m.id)}
											className="accent-brand"
										/>
										<span className="truncate text-foreground">{m.title}</span>
									</label>
								);
							})}
						</div>
					</div>
				)}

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
						{submitting ? "保存中…" : editing ? "保存修改" : "创建管理员"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}
