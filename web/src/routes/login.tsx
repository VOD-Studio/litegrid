import { useLogin } from "@features/auth/api/auth-api";
import { loginSchema } from "@features/auth/model/schema";
import { Button, Input } from "@heroui/react";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ClipboardCheck } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({
	component: LoginPage,
});

function LoginPage() {
	const navigate = useNavigate();
	const login = useLogin();

	const form = useForm({
		defaultValues: { username: "", password: "" },
		validators: { onSubmit: loginSchema },
		onSubmit: async ({ value }) => {
			try {
				await login.mutateAsync(value);
				toast.success("欢迎回来");
				await navigate({ to: "/admin", replace: true });
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "登录失败");
			}
		},
	});

	return (
		<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] px-4 py-10">
			<div className="w-full max-w-sm rounded-2xl border border-zinc-200/90 bg-white p-7 shadow-xs">
				<div className="mb-6 flex items-center gap-3">
					<div className="flex size-10 items-center justify-center rounded-xl bg-zinc-900 text-white">
						<ClipboardCheck className="size-5" />
					</div>
					<div>
						<h1 className="text-lg font-semibold tracking-tight text-zinc-900">
							Litegrid 管理后台
						</h1>
						<p className="text-xs text-zinc-500">问题整改表单配置与进度追踪</p>
					</div>
				</div>

				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<form.Field name="username">
						{(field) => (
							<div className="space-y-1.5">
								<label
									htmlFor="login-username"
									className="block text-sm font-medium text-zinc-800"
								>
									管理员用户名
								</label>
								<Input
									id="login-username"
									fullWidth
									autoComplete="username"
									placeholder="请输入用户名"
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
									onBlur={field.handleBlur}
								/>
								{field.state.meta.errors[0] && (
									<p className="text-xs text-red-600">
										{typeof field.state.meta.errors[0] === "string"
											? field.state.meta.errors[0]
											: field.state.meta.errors[0]?.message}
									</p>
								)}
							</div>
						)}
					</form.Field>

					<form.Field name="password">
						{(field) => (
							<div className="space-y-1.5">
								<label
									htmlFor="login-password"
									className="block text-sm font-medium text-zinc-800"
								>
									密码
								</label>
								<Input
									id="login-password"
									type="password"
									fullWidth
									autoComplete="current-password"
									placeholder="请输入密码"
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
									onBlur={field.handleBlur}
								/>
								{field.state.meta.errors[0] && (
									<p className="text-xs text-red-600">
										{typeof field.state.meta.errors[0] === "string"
											? field.state.meta.errors[0]
											: field.state.meta.errors[0]?.message}
									</p>
								)}
							</div>
						)}
					</form.Field>

					<Button type="submit" variant="primary" fullWidth isDisabled={login.isPending}>
						{login.isPending ? "登录中..." : "登录后台"}
					</Button>
				</form>
			</div>
		</div>
	);
}
