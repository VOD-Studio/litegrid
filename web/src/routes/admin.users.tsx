import type { AdminDTO } from "@entities/admin/model/types";
import {
	useAdminUsers,
	useBatchImportUsers,
	useCreateAdminUser,
	useDeleteAdminUser,
	useImportUsersXlsx,
	useUpdateAdminUser,
} from "@features/projects/api/projects-api";
import { BatchImportMembersModal } from "@features/projects/ui/ProjectModals";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Search, Trash2, Upload, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/users")({
	component: AdminUsersPage,
});

/**
 * 管理员：系统普通用户管理中心（支持新增、修改信息、重置密码、启用/禁用、删除及文本/Excel 批量导入）。
 */
function AdminUsersPage() {
	const { data: users = [], isLoading } = useAdminUsers();
	const createUser = useCreateAdminUser();
	const updateUser = useUpdateAdminUser();
	const deleteUser = useDeleteAdminUser();
	const batchImport = useBatchImportUsers();
	const importXlsx = useImportUsersXlsx();

	const [q, setQ] = useState("");
	const [formModal, setFormModal] = useState<{ open: boolean; editing: AdminDTO | null }>({
		open: false,
		editing: null,
	});
	const [importOpen, setImportOpen] = useState(false);

	const filtered = useMemo(() => {
		const kw = q.trim().toLowerCase();
		if (!kw) return users;
		return users.filter((u) =>
			[u.display_name, u.username, u.department ?? "", u.phone ?? ""].some((s) =>
				s.toLowerCase().includes(kw),
			),
		);
	}, [users, q]);

	const existingKeys = useMemo(
		() => new Set(users.map((u) => `${u.display_name}\u0000${u.department ?? ""}`)),
		[users],
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="shrink-0 px-5 pt-6 pb-4 md:px-9">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h1 className="font-display text-[26px] font-semibold">用户管理</h1>
						<p className="mt-1 text-xs text-muted">
							管理系统内所有普通用户账号、部门与联系方式，支持单个修改及批量导入。
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={() => setImportOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-paper-2 px-3.5 text-xs font-medium text-ink-2 hover:bg-mist"
						>
							<Upload className="size-4" />
							批量导入用户
						</button>
						<button
							type="button"
							onClick={() => setFormModal({ open: true, editing: null })}
							className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							新增普通用户
						</button>
					</div>
				</div>

				<div className="mt-4 flex flex-wrap items-center gap-3">
					<label className="relative block w-64">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
						<input
							type="text"
							value={q}
							onChange={(e) => setQ(e.target.value)}
							placeholder="搜索姓名、部门、账号或手机号"
							className="h-9 w-full rounded-xl bg-paper-2 pr-3 pl-9 text-xs outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<span className="num text-xs text-muted">共 {filtered.length} 位普通用户</span>
				</div>
			</header>

			<ScrollArea
				className="flex-1"
				viewportClassName="px-5 pb-12 md:px-9"
				aria-label="用户列表"
			>
				<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
					<div className="overflow-x-auto">
						<table className="w-full border-collapse text-left text-xs">
							<thead>
								<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
									<th className="px-4 py-3 font-semibold">姓名</th>
									<th className="px-3 py-3 font-semibold">部门 / 岗位</th>
									<th className="px-3 py-3 font-semibold">登录账号</th>
									<th className="px-3 py-3 font-semibold">联系电话</th>
									<th className="px-3 py-3 font-semibold">状态</th>
									<th className="px-4 py-3 text-right font-semibold">操作</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-[#eef1f5]">
								{isLoading && (
									<tr>
										<td colSpan={6} className="py-10 text-center text-muted">
											正在加载用户列表…
										</td>
									</tr>
								)}
								{!isLoading && filtered.length === 0 && (
									<tr>
										<td colSpan={6} className="py-12 text-center text-muted">
											暂无普通用户，可点击右上角新增或批量导入
										</td>
									</tr>
								)}
								{filtered.map((u) => (
									<tr key={u.id} className="hover:bg-[#f8fafc]">
										<td className="px-4 py-3 font-semibold text-foreground">
											<span className="inline-flex items-center gap-2">
												<span className="flex size-7 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-deep">
													{u.display_name.slice(0, 1)}
												</span>
												{u.display_name}
											</span>
										</td>
										<td className="px-3 py-3 text-muted">
											{u.department || "—"}
										</td>
										<td className="px-3 py-3 font-mono text-ink-2">
											{u.username}
										</td>
										<td className="num px-3 py-3 text-muted">
											{u.phone || "—"}
										</td>
										<td className="px-3 py-3">
											<span
												className={
													u.disabled
														? "rounded-full bg-st-rej-soft px-2 py-0.5 font-medium text-st-rej-fg"
														: "rounded-full bg-st-ok-soft px-2 py-0.5 font-medium text-st-ok-fg"
												}
											>
												{u.disabled ? "已禁用" : "正常"}
											</span>
										</td>
										<td className="px-4 py-3 text-right whitespace-nowrap">
											<div className="inline-flex items-center gap-1.5">
												<button
													type="button"
													onClick={() =>
														setFormModal({ open: true, editing: u })
													}
													className="rounded-lg bg-paper-2 px-2.5 py-1 font-medium text-ink-2 hover:bg-mist"
												>
													修改信息
												</button>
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
													className="rounded-lg bg-paper-2 px-2.5 py-1 font-medium text-muted hover:bg-mist"
												>
													{u.disabled ? "启用" : "禁用"}
												</button>
												<button
													type="button"
													aria-label="删除用户"
													onClick={async () => {
														await deleteUser.mutateAsync(u.id);
														toast.success(
															`已删除用户「${u.display_name}」`,
														);
													}}
													className="rounded-lg p-1.5 text-st-rej-fg hover:bg-st-rej-soft"
												>
													<Trash2 className="size-3.5" />
												</button>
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

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={editing ? "修改用户信息" : "新增普通用户"}
			side="center"
			width={440}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">
					{editing ? "修改普通用户信息" : "新增普通用户"}
				</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={handleSubmit} className="space-y-3.5 p-6 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold">姓名 *</span>
					<input
						type="text"
						required
						value={displayName}
						onChange={(e) => setDisplayName(e.target.value)}
						className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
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
							className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
				)}
				<div className="grid grid-cols-2 gap-3">
					<label className="block space-y-1">
						<span className="font-semibold">部门 / 岗位</span>
						<input
							type="text"
							value={department}
							onChange={(e) => setDepartment(e.target.value)}
							className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">联系电话</span>
						<input
							type="text"
							value={phone}
							onChange={(e) => setPhone(e.target.value)}
							className="num h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<label className="block space-y-1">
						<span className="font-semibold">
							{editing ? "重置登录密码（留空不改）" : "初始密码（默认 123456）"}
						</span>
						<input
							type="password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="至少 6 位"
							className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">扫码防误点 PIN（选填）</span>
						<input
							type="text"
							value={pinCode}
							onChange={(e) => setPinCode(e.target.value)}
							placeholder="如 4 位数字"
							className="num h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
				</div>
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "保存中…" : "保存"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}
