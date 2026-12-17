import { useLogin } from "@features/auth/api/auth-api";
import { loginSchema } from "@features/auth/model/schema";
import { cn } from "@shared/lib/cn";
import { LogoMark } from "@shared/ui/Logo";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/login")({
	component: LoginPage,
});

function firstError(errors: unknown[]) {
	const e = errors[0];
	if (!e) return "";
	return typeof e === "string" ? e : ((e as { message?: string }).message ?? "");
}

/** 登录页：浅底上淡淡的方格纹理（呼应标志），中间一张纸面卡片；失败时卡片轻摇并展开错误提示。 */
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
				setError(err instanceof Error ? err.message : "用户名或密码不正确");
				setShake((n) => n + 1);
			}
		},
	});

	const field =
		"mt-1.5 block h-[46px] w-full rounded-xl bg-paper-2 px-3.5 text-[15px] outline-none transition focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]";

	return (
		<div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-paper px-4 py-10">
			<div
				aria-hidden="true"
				className="absolute inset-0 [mask-image:radial-gradient(ellipse_60%_55%_at_50%_45%,#000_20%,transparent_75%)]"
				style={{
					backgroundImage:
						"linear-gradient(rgba(31,30,29,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(31,30,29,0.045) 1px, transparent 1px)",
					backgroundSize: "44px 44px",
				}}
			/>
			<div
				key={shake}
				className={cn(
					"lg-rise relative w-full max-w-[400px] rounded-3xl bg-white px-9 pt-10 pb-8 shadow-[var(--shadow-soft)]",
					shake > 0 && "lg-shake",
				)}
			>
				<LogoMark size={40} />
				<h1 className="mt-5 font-display text-[26px] font-semibold">登录 Litegrid</h1>
				<p className="mt-1.5 text-muted">项目管理、甘特图看板与整改填报</p>

				<div className="lg-collapse" data-open={Boolean(error)}>
					<div>
						<p
							role="alert"
							className="mt-3.5 rounded-[10px] bg-st-rej-soft px-3 py-2.5 text-[13.5px] text-[#8a2219]"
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
							<label className="block text-[13px] font-medium text-ink-2">
								用户名
								<input
									value={f.state.value}
									onChange={(e) => f.handleChange(e.target.value)}
									onBlur={f.handleBlur}
									autoComplete="username"
									className={field}
								/>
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
							<label className="block text-[13px] font-medium text-ink-2">
								密码
								<span className="relative block">
									<input
										type={showPw ? "text" : "password"}
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
										onBlur={f.handleBlur}
										autoComplete="current-password"
										className={cn(field, "pr-11")}
									/>
									<button
										type="button"
										onClick={() => setShowPw((v) => !v)}
										aria-label={showPw ? "隐藏密码" : "显示密码"}
										className="absolute top-[13px] right-1.5 flex size-8 items-center justify-center rounded-lg text-muted hover:bg-mist"
									>
										{showPw ? (
											<EyeOff className="size-[18px]" />
										) : (
											<Eye className="size-[18px]" />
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
						className="flex h-12 w-full items-center justify-center gap-2 rounded-[13px] bg-brand text-[15px] font-semibold text-white transition hover:bg-brand-deep active:scale-[0.98] disabled:opacity-70"
					>
						{login.isPending && (
							<span className="size-[17px] animate-spin rounded-full border-[2.5px] border-white/35 border-t-white" />
						)}
						{login.isPending ? "正在登录" : "登录"}
					</button>
				</form>
			</div>
		</div>
	);
}
