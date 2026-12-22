import { useLogin } from "@features/auth/api/auth-api";
import { loginSchema } from "@features/auth/model/schema";
import { cn } from "@shared/lib/cn";
import { Logo } from "@shared/ui/Logo";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Lock, User } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/login")({
	component: LoginPage,
});

function firstError(errors: unknown[]) {
	const e = errors[0];
	if (!e) return "";
	return typeof e === "string" ? e : ((e as { message?: string }).message ?? "");
}

/** 登录页：现代极简工程风，深石板灰网格背景点缀 + 1px 清晰描边登录卡片。 */
function LoginPage() {
	const navigate = useNavigate();
	const login = useLogin();
	const [error, setError] = useState("");
	const [shake, setShake] = useState(0);
	const [showPw, setShowPw] = useState(false);

	const form = useForm({
		defaultValues: { username: "", password: "" },
		validators: { onSubmit: loginSchema },
		onSubmit: async ({ value }) => {
			setError("");
			try {
				const user = await login.mutateAsync(value);
				if (user.role === "member") {
					await navigate({ to: "/my", replace: true });
				} else {
					await navigate({ to: "/admin", replace: true });
				}
			} catch (err) {
				setError(err instanceof Error ? err.message : "账号/手机号或密码不正确");
				setShake((n) => n + 1);
			}
		},
	});

	const field =
		"mt-1.5 block h-11 w-full rounded-lg border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-foreground outline-none transition placeholder:text-slate-400 focus:border-brand focus:shadow-[inset_0_0_0_1px_var(--focus)]";

	return (
		<div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-slate-950 px-4 py-8">
			<div
				aria-hidden="true"
				className="absolute inset-0 opacity-35"
				style={{
					backgroundImage:
						"linear-gradient(rgba(148,163,184,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.16) 1px, transparent 1px)",
					backgroundSize: "36px 36px",
				}}
			/>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute -top-32 left-1/2 h-80 w-[560px] -translate-x-1/2 rounded-full bg-indigo-500/20 blur-3xl"
			/>

			<div
				key={shake}
				className={cn(
					"lg-rise relative w-full max-w-[408px] rounded-2xl border border-slate-200/90 bg-white px-6 py-8 shadow-2xl sm:px-8 sm:py-9",
					shake > 0 && "lg-shake",
				)}
			>
				<Logo size={32} />
				<h1 className="mt-5 font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
					登录工作台
				</h1>
				<p className="mt-1 text-xs leading-relaxed text-muted">
					工作任务排期、甘特图协同与验收整改闭环平台
				</p>

				<div className="lg-collapse" data-open={Boolean(error)}>
					<div>
						<p
							role="alert"
							className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
						>
							{error}
						</p>
					</div>
				</div>

				<form
					className="mt-5 space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<form.Field name="username">
						{(f) => (
							<label className="block text-xs font-semibold text-ink-2">
								手机号 / 管理员账号
								<span className="relative block">
									<User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
									<input
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
										onBlur={f.handleBlur}
										autoComplete="username"
										placeholder="普通用户输入手机号，管理员输入账号名"
										className={field}
									/>
								</span>
								{firstError(f.state.meta.errors) && (
									<span className="mt-1 block text-xs text-st-rej-fg">
										{firstError(f.state.meta.errors)}
									</span>
								)}
							</label>
						)}
					</form.Field>
					<form.Field name="password">
						{(f) => (
							<label className="block text-xs font-semibold text-ink-2">
								密码
								<span className="relative block">
									<Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
									<input
										type={showPw ? "text" : "password"}
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
										onBlur={f.handleBlur}
										autoComplete="current-password"
										placeholder="输入密码（普通用户默认 123456）"
										className={cn(field, "pr-11")}
									/>
									<button
										type="button"
										onClick={() => setShowPw((v) => !v)}
										aria-label={showPw ? "隐藏密码" : "显示密码"}
										className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
									>
										{showPw ? (
											<EyeOff className="size-4" />
										) : (
											<Eye className="size-4" />
										)}
									</button>
								</span>
								{firstError(f.state.meta.errors) && (
									<span className="mt-1 block text-xs text-st-rej-fg">
										{firstError(f.state.meta.errors)}
									</span>
								)}
							</label>
						)}
					</form.Field>
					<button
						type="submit"
						disabled={login.isPending}
						className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand text-sm font-semibold text-white shadow-xs transition hover:bg-brand-deep active:scale-[0.99] disabled:opacity-65"
					>
						{login.isPending && (
							<span className="size-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
						)}
						{login.isPending ? "正在登录…" : "登录"}
					</button>
					<p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
						普通用户请使用管理员登记的
						<strong className="font-semibold text-slate-700">手机号 + 密码</strong>
						登录个人看板，登录后的任务将按姓名与扫码/分享链接任务自动关联。
					</p>
				</form>
			</div>
		</div>
	);
}
