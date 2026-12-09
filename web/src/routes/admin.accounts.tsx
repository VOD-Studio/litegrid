import {
	useAdminAccounts,
	useCreateAccount,
	useUpdateAccount,
} from "@features/admin-accounts/api/accounts-api";
import { createAccountSchema } from "@features/admin-accounts/model/schema";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/auth-api";
import { Button, Card, Chip, FieldError, Input, Label, TextField } from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { LoadingRegion, SkeletonRows } from "@shared/ui/Loading";
import { useForm } from "@tanstack/react-form";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, Plus, UserCheck, UserX } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const ROLE_OPTIONS = [
	{ value: "admin", label: "管理员", description: "可管理所有表单、问题与导出" },
	{ value: "super_admin", label: "超级管理员", description: "包含管理员账号管理权限" },
];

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
				<div className="py-16 text-center text-sm text-muted">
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
			title="管理员账号"
			description="所有管理员共享后台表单与导出工作台；禁用账号将立即使其现有会话失效。"
			action={
				<Button
					size="sm"
					onPress={() => setCreateOpen(true)}
					className="bg-brand text-white hover:bg-brand-deep"
				>
					<Plus className="size-4" />
					新建管理员
				</Button>
			}
		>
			{isLoading ? (
				<LoadingRegion label="正在加载管理员">
					<SkeletonRows count={3} avatar rowClassName="h-16" />
				</LoadingRegion>
			) : (
				<Card className="overflow-hidden p-0">
					<div className="divide-y divide-border">
						{accounts.map((acc) => (
							<div
								key={acc.id}
								className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
							>
								<div className="space-y-1">
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-medium text-foreground">
											{acc.display_name}
										</span>
										<span className="text-xs text-muted">@{acc.username}</span>
										<Chip
											size="sm"
											variant="soft"
											color={
												acc.role === "super_admin" ? "accent" : "default"
											}
										>
											{acc.role === "super_admin" ? "超级管理员" : "管理员"}
										</Chip>
										{acc.disabled && (
											<Chip size="sm" variant="soft" color="danger">
												已禁用
											</Chip>
										)}
									</div>
									<p className="text-xs text-muted">
										创建于 {formatDateTime(acc.created_at)}
									</p>
								</div>

								<div className="flex items-center gap-2">
									<Button
										size="sm"
										variant="outline"
										onPress={() =>
											void handleResetPassword(acc.id, acc.username)
										}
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
				</Card>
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
						{(field) => {
							const errMsg =
								typeof field.state.meta.errors[0] === "string"
									? field.state.meta.errors[0]
									: field.state.meta.errors[0]?.message;
							return (
								<TextField
									fullWidth
									isRequired
									isInvalid={Boolean(errMsg)}
									value={field.state.value}
									onChange={field.handleChange}
								>
									<Label>登录用户名</Label>
									<Input />
									{errMsg && <FieldError>{errMsg}</FieldError>}
								</TextField>
							);
						}}
					</form.Field>
					<form.Field name="display_name">
						{(field) => (
							<TextField
								fullWidth
								value={field.state.value}
								onChange={field.handleChange}
							>
								<Label>展示名称</Label>
								<Input placeholder="例如：巡检员小王" />
							</TextField>
						)}
					</form.Field>
					<form.Field name="password">
						{(field) => {
							const errMsg =
								typeof field.state.meta.errors[0] === "string"
									? field.state.meta.errors[0]
									: field.state.meta.errors[0]?.message;
							return (
								<TextField
									fullWidth
									isRequired
									isInvalid={Boolean(errMsg)}
									value={field.state.value}
									onChange={field.handleChange}
								>
									<Label>初始密码（至少 6 位）</Label>
									<Input type="password" />
									{errMsg && <FieldError>{errMsg}</FieldError>}
								</TextField>
							);
						}}
					</form.Field>
					<form.Field name="role">
						{(field) => (
							<AppSelect
								label="角色"
								options={ROLE_OPTIONS}
								value={field.state.value}
								onChange={(v) => field.handleChange(v as "admin" | "super_admin")}
							/>
						)}
					</form.Field>
				</form>
			</DialogShell>
		</PageShell>
	);
}
