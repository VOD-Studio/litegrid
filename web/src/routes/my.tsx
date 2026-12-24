import {
	authKeys,
	fetchMe,
	useChangeMyPassword,
	useLogout,
	useMe,
} from "@features/auth/api/auth-api";
import { Logo } from "@shared/ui/Logo";
import { Sheet } from "@shared/ui/Sheet";
import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { ChevronDown, KeyRound, LogOut, Phone, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/my")({
	beforeLoad: async ({ context }) => {
		try {
			await context.queryClient.ensureQueryData({
				queryKey: authKeys.me(),
				queryFn: fetchMe,
				staleTime: 60_000,
			});
		} catch {
			throw redirect({ to: "/login", replace: true });
		}
	},
	component: MemberLayout,
});

/**
 * 普通用户无侧边栏清爽工作台壳：
 * - 移除左侧侧边栏，仅保留轻量固定顶栏 + 全宽主看板；
 * - 顶栏右上角提供账号信息展示、自助修改密码与退出登录入口。
 */
function MemberLayout() {
	const navigate = useNavigate();
	const { data: me } = useMe();
	const logout = useLogout();
	const changePwd = useChangeMyPassword();

	const [menuOpen, setMenuOpen] = useState(false);
	const [pwdModalOpen, setPwdModalOpen] = useState(false);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!menuOpen) return;
		const onMouseDown = (e: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setMenuOpen(false);
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setMenuOpen(false);
		};
		document.addEventListener("mousedown", onMouseDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("mousedown", onMouseDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [menuOpen]);

	if (!me) return null;

	const handleLogout = async () => {
		setMenuOpen(false);
		await logout.mutateAsync();
		toast.success("已退出登录");
		await navigate({ to: "/login", replace: true });
	};

	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-paper">
			{/* 轻量顶部导航栏（取代原左侧侧边栏） */}
			<header className="sticky top-0 z-30 h-14 shrink-0 border-b border-line bg-white/95 backdrop-blur-sm">
				<div className="mx-auto flex h-full max-w-[1320px] items-center justify-between gap-3 px-4 md:px-7">
					<Link to="/my" className="flex items-center gap-2.5 focus:outline-none">
						<Logo size={26} />
						<span className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-deep">
							个人看板
						</span>
					</Link>

					{/* 右侧个人账号操作区（修改密码 & 退出登录） */}
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => setPwdModalOpen(true)}
							className="hidden h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-foreground transition hover:bg-paper sm:inline-flex"
						>
							<KeyRound className="size-3.5 text-muted" />
							<span>修改密码</span>
						</button>
						<button
							type="button"
							onClick={() => void handleLogout()}
							className="hidden h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-muted transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 sm:inline-flex"
						>
							<LogOut className="size-3.5" />
							<span>退出登录</span>
						</button>

						{/* 个人头像胶囊与移动端下拉菜单 */}
						<div ref={menuRef} className="relative">
							<button
								type="button"
								aria-label="个人账号菜单"
								aria-expanded={menuOpen}
								onClick={() => setMenuOpen((v) => !v)}
								className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-paper/80 px-2.5 text-xs font-medium text-foreground transition hover:border-slate-300 hover:bg-white"
							>
								<span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-brand text-[11px] font-bold text-white">
									{me.display_name.slice(0, 1)}
								</span>
								<span className="max-w-[96px] truncate font-semibold">
									{me.display_name}
								</span>
								<ChevronDown className="size-3.5 text-muted" />
							</button>

							{menuOpen && (
								<div className="absolute right-0 z-50 mt-1.5 w-60 overflow-hidden rounded-xl border border-line bg-white p-1.5 shadow-xl">
									<div className="border-b border-line px-3 py-2.5">
										<div className="truncate text-xs font-semibold text-foreground">
											{me.display_name}
										</div>
										<div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
											{me.department && <span>{me.department}</span>}
											{me.department && me.phone && <span>·</span>}
											{me.phone && (
												<span className="num inline-flex items-center gap-1">
													<Phone className="size-3" />
													{me.phone}
												</span>
											)}
										</div>
									</div>
									<div className="space-y-0.5 pt-1">
										<button
											type="button"
											onClick={() => {
												setMenuOpen(false);
												setPwdModalOpen(true);
											}}
											className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-medium text-foreground hover:bg-paper"
										>
											<KeyRound className="size-3.5 text-muted" />
											<span>修改登录密码</span>
										</button>
										<button
											type="button"
											onClick={() => void handleLogout()}
											className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
										>
											<LogOut className="size-3.5" />
											<span>退出登录</span>
										</button>
									</div>
								</div>
							)}
						</div>
					</div>
				</div>
			</header>

			{/* 主看板区域 */}
			<main className="flex min-h-0 flex-1 flex-col overflow-hidden">
				<Outlet />
			</main>

			<ChangePasswordModal
				open={pwdModalOpen}
				onClose={() => setPwdModalOpen(false)}
				submitting={changePwd.isPending}
				onSubmit={async (oldPassword, newPassword) => {
					await changePwd.mutateAsync({
						old_password: oldPassword,
						new_password: newPassword,
					});
					toast.success("登录密码已修改");
					setPwdModalOpen(false);
				}}
			/>
		</div>
	);
}

function ChangePasswordModal({
	open,
	onClose,
	submitting,
	onSubmit,
}: {
	open: boolean;
	onClose: () => void;
	submitting: boolean;
	onSubmit: (oldPwd: string, newPwd: string) => Promise<void>;
}) {
	const [oldPwd, setOldPwd] = useState("");
	const [newPwd, setNewPwd] = useState("");
	const [confirmPwd, setConfirmPwd] = useState("");

	useEffect(() => {
		if (!open) return;
		setOldPwd("");
		setNewPwd("");
		setConfirmPwd("");
	}, [open]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (newPwd.length < 6) {
			toast.error("新密码至少需要 6 位");
			return;
		}
		if (newPwd !== confirmPwd) {
			toast.error("两次输入的新密码不一致");
			return;
		}
		try {
			await onSubmit(oldPwd, newPwd);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "修改密码失败");
		}
	};

	const inputCls =
		"h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand";

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="修改登录密码"
			side="center"
			width={420}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-line px-5 py-4">
				<h3 className="font-display text-base font-bold text-foreground">修改登录密码</h3>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 items-center justify-center rounded-lg border border-line text-muted hover:bg-paper"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={handleSubmit} className="space-y-3.5 p-5 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold">当前密码 *</span>
					<input
						type="password"
						required
						value={oldPwd}
						onChange={(e) => setOldPwd(e.target.value)}
						placeholder="请输入当前登录密码"
						className={inputCls}
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">新密码（至少 6 位）*</span>
					<input
						type="password"
						required
						minLength={6}
						value={newPwd}
						onChange={(e) => setNewPwd(e.target.value)}
						placeholder="请输入新密码"
						className={inputCls}
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">确认新密码 *</span>
					<input
						type="password"
						required
						minLength={6}
						value={confirmPwd}
						onChange={(e) => setConfirmPwd(e.target.value)}
						placeholder="请再次输入新密码"
						className={inputCls}
					/>
				</label>
				<div className="flex justify-end gap-2 pt-2">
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
						{submitting ? "提交中…" : "确认修改"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}
