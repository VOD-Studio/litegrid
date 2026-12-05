import { useLogin } from "@features/auth/api/auth-api";
import { loginSchema } from "@features/auth/model/schema";
import { Button, Card, FieldError, Input, Label, TextField } from "@heroui/react";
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
			<Card className="w-full max-w-sm">
				<Card.Header className="flex-row items-center gap-3 pb-2">
					<div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
						<ClipboardCheck className="size-5" />
					</div>
					<div>
						<Card.Title className="text-lg">Litegrid 管理后台</Card.Title>
						<Card.Description>问题整改表单配置与进度追踪</Card.Description>
					</div>
				</Card.Header>
				<Card.Content className="pt-2">
					<form
						className="space-y-4"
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
										isInvalid={Boolean(errMsg)}
										value={field.state.value}
										onChange={field.handleChange}
									>
										<Label>管理员用户名</Label>
										<Input
											autoComplete="username"
											placeholder="请输入用户名"
											onBlur={field.handleBlur}
										/>
										{errMsg && <FieldError>{errMsg}</FieldError>}
									</TextField>
								);
							}}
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
										isInvalid={Boolean(errMsg)}
										value={field.state.value}
										onChange={field.handleChange}
									>
										<Label>密码</Label>
										<Input
											type="password"
											autoComplete="current-password"
											placeholder="请输入密码"
											onBlur={field.handleBlur}
										/>
										{errMsg && <FieldError>{errMsg}</FieldError>}
									</TextField>
								);
							}}
						</form.Field>

						<Button
							type="submit"
							variant="primary"
							fullWidth
							isDisabled={login.isPending}
						>
							{login.isPending ? "登录中..." : "登录后台"}
						</Button>
					</form>
				</Card.Content>
			</Card>
		</div>
	);
}
