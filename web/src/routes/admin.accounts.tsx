import {
	useAdminAccounts,
	useCreateAccount,
	useUpdateAccount,
} from "@features/admin-accounts/api/accounts-api";
import { createAccountSchema } from "@features/admin-accounts/model/schema";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/auth-api";
import { Button, Chip, Input, Spinner } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { DialogShell } from "@shared/ui/DialogShell";
import { useForm } from "@tanstack/react-form";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, Plus, UserCheck, UserX } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/accounts")({
	component: AdminAccountsPage,
});

function AdminAccountsPage() {
	const { data: me } = useMe();
	const isSuperAdmin = me?.role === "super_admin";
	const { data: accounts = [], isLoading } = useAdminAccounts(isSuperAdmin);
	const createAccount = useCreateAccount();
	const updateAccount = useUpdateAccount();
	const [createOpen, setCreateOpen] = useState(false);

	const form = useForm({
		defaultValues: {
			username: "",
			display_name: "",
			password: "",
			role: "admin" as "admin" | "super_admin",
		},
		validators: { onSubmit: createAccountSchema },
		onSubmit: async ({ value }) => {
			try {
				await createAccount.mutateAsync(value);
				toast.success("已创建管理员账号");
				form.reset();
				setCreateOpen(false);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "创建失败");
			}
		},
	});

	if (!isSuperAdmin) {
		return (
			<PageShell>
				<div className="py-16 text-center text-sm text-zinc-500">
					仅超级管理员可查看和管理后台账号。
				</div>
			</PageShell>
		);
	}

	const handleResetPassword = async (id: string, username: string) => {
		const next = window.prompt(`为管理员「${username}」输入新密码（至少 6 位）：`);
		if (!next) return;
		if (next.length < 6) {
			toast.error("密码至少 6 位");
			return;
		}
		try {
			await updateAccount.mutateAsync({ id, new_password: next });
			toast.success("已重置密码并踢出旧会话");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "重置失败");
		}
	};

	return (
		<PageShell
			description="所有管理员共享后台表单与导出工作台；禁用账号将立即使其现有会话失效。"
			action={
				<Button size="sm" variant="primary" onPress={() => setCreateOpen(true)}>
					<Plus className="size-4" />
					新建管理员
				</Button>
			}
		>
			{isLoading ? (
				<div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
					<Spinner size="sm" />
					加载管理员列表...
				</div>
			) : (
				<div className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
					{accounts.map((acc) => (
						<div
							key={acc.id}
							className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
						>
							<div className="space-y-1">
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-medium text-zinc-900">
										{acc.display_name}
									</span>
									<span className="text-xs text-zinc-500">@{acc.username}</span>
									<Chip
										size="sm"
										variant="soft"
										color={acc.role === "super_admin" ? "accent" : "default"}
									>
										{acc.role === "super_admin" ? "超级管理员" : "管理员"}
									</Chip>
									{acc.disabled && (
										<Chip size="sm" variant="soft" color="danger">
											已禁用
										</Chip>
									)}
								</div>
								<p className="text-xs text-zinc-400">
									创建于 {formatDateTime(acc.created_at)}
								</p>
							</div>

							<div className="flex items-center gap-2">
								<Button
									size="sm"
									variant="outline"
									onPress={() => void handleResetPassword(acc.id, acc.username)}
								>
									<KeyRound className="size-3.5" />
									重置密码
								</Button>
								{acc.id !== me?.id && (
									<Button
										size="sm"
										variant={acc.disabled ? "secondary" : "danger-soft"}
										onPress={() =>
											updateAccount.mutate(
												{ id: acc.id, disabled: !acc.disabled },
												{
													onSuccess: () =>
														toast.success(
															acc.disabled
																? "已启用账号"
																: "已禁用账号",
														),
												},
											)
										}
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
									</Button>
								)}
							</div>
						</div>
					))}
				</div>
			)}

			<DialogShell
				open={createOpen}
				onClose={() => setCreateOpen(false)}
				title="新建管理员账号"
				size="sm"
				footer={
					<>
						<Button variant="outline" onPress={() => setCreateOpen(false)}>
							取消
						</Button>
						<Button
							type="submit"
							form="create-account-form"
							variant="primary"
							isDisabled={createAccount.isPending}
						>
							{createAccount.isPending ? "创建中..." : "创建"}
						</Button>
					</>
				}
			>
				<form
					id="create-account-form"
					className="space-y-3.5"
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<form.Field name="username">
						{(field) => (
							<div className="space-y-1">
								<label
									htmlFor="acc-username"
									className="block text-sm font-medium text-zinc-800"
								>
									登录用户名 *
								</label>
								<Input
									id="acc-username"
									fullWidth
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						)}
					</form.Field>
					<form.Field name="display_name">
						{(field) => (
							<div className="space-y-1">
								<label
									htmlFor="acc-display"
									className="block text-sm font-medium text-zinc-800"
								>
									展示名称
								</label>
								<Input
									id="acc-display"
									fullWidth
									placeholder="例如：巡检员小王"
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						)}
					</form.Field>
					<form.Field name="password">
						{(field) => (
							<div className="space-y-1">
								<label
									htmlFor="acc-pass"
									className="block text-sm font-medium text-zinc-800"
								>
									初始密码（至少 6 位）*
								</label>
								<Input
									id="acc-pass"
									type="password"
									fullWidth
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						)}
					</form.Field>
					<form.Field name="role">
						{(field) => (
							<div className="space-y-1">
								<label
									htmlFor="acc-role"
									className="block text-sm font-medium text-zinc-800"
								>
									角色
								</label>
								<select
									id="acc-role"
									value={field.state.value}
									onChange={(e) =>
										field.handleChange(
											e.target.value as "admin" | "super_admin",
										)
									}
									className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm"
								>
									<option value="admin">管理员</option>
									<option value="super_admin">超级管理员</option>
								</select>
							</div>
						)}
					</form.Field>
				</form>
			</DialogShell>
		</PageShell>
	);
}
