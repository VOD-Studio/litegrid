import {
	type AssigneeProgressDTO,
	getIssueDisplayTitle,
	type IssueDTO,
	type PublicFormMetaDTO,
} from "@entities/form/model/types";
import {
	calcDurationDays,
	computeAverageProgress,
	computeTaskAlert,
	extractISODate,
	getTaskCompletionState,
	getTaskProgressPct,
	type TaskCompletionFilter,
} from "@entities/project/model/deadline";
import {
	useJoinPublicProject,
	usePublicCreateTasksBatch,
	usePublicDeleteSelfTask,
	usePublicSubmitTaskProgress,
	usePublicTaskLogs,
	usePublicUpdateSelfTask,
	useVerifyPublicPin,
} from "@features/projects/api/projects-api";
import {
	MultiTaskComposerSheet,
	type MultiTaskOutputItem,
} from "@features/projects/ui/MultiTaskComposerSheet";
import { ProjectGanttChart } from "@features/projects/ui/ProjectGanttChart";
import { EditSingleTaskModal } from "@features/projects/ui/ProjectModals";
import { TaskProgressDrawer } from "@features/projects/ui/TaskProgressDrawer";
import {
	usePublicAssigneeIssues,
	usePublicAssigneesOverview,
	usePublicFormMeta,
	useUnlockPublicForm,
} from "@features/public-rectify/api/public-api";
import { cn } from "@shared/lib/cn";
import { Logo, LogoMark } from "@shared/ui/Logo";
import { Sheet } from "@shared/ui/Sheet";
import { Link } from "@tanstack/react-router";
import {
	ArrowRight,
	GanttChart,
	Image as ImageIcon,
	KeyRound,
	ListChecks,
	Lock,
	LogOut,
	Plus,
	Search,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const STATUS_TABS: Array<{ key: TaskCompletionFilter; label: string }> = [
	{ key: "all", label: "全部" },
	{ key: "pending", label: "未开始" },
	{ key: "in_progress", label: "进行中" },
	{ key: "completed", label: "已完成" },
	{ key: "rejected", label: "已驳回" },
];

function storageKey(token: string) {
	return `litegrid:public-project:${token}:assignee`;
}

function pinSessionKey(token: string, assigneeId: string) {
	return `litegrid:public-project:${token}:pin:${assigneeId}`;
}

export interface PublicProjectExperienceProps {
	token: string;
	initialAssigneeId?: string;
}

/**
 * 管理员专属扫码 / 分享链接填报工作台（/p/$token）：
 * 1. 若设访问口令则先解锁；
 * 2. 选择已有姓名进入个人填报，或通过「新建账户」加入（自动同步至当前管理员的用户列表）；
 * 3. 个人填报看板提供顶部 4 项核心指标 + 任务清单 / 甘特图切换，支持填报进度、上传照片与给自己添加任务。
 */
export function PublicProjectExperience({
	token,
	initialAssigneeId,
}: PublicProjectExperienceProps) {
	const { data: meta, isLoading, error } = usePublicFormMeta(token);
	const unlock = useUnlockPublicForm(token);

	const unlocked = Boolean(meta?.unlocked);
	const { data: overview, isLoading: overviewLoading } = usePublicAssigneesOverview(
		token,
		unlocked,
	);

	const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | null>(() => {
		if (initialAssigneeId) return initialAssigneeId;
		if (typeof window === "undefined") return null;
		return window.localStorage.getItem(storageKey(token));
	});
	const [verifiedPin, setVerifiedPin] = useState(false);
	const [pinPendingAssignee, setPinPendingAssignee] = useState<{
		id: string;
		name: string;
	} | null>(null);

	// 若本地缓存的人员已被管理员删除或移除，自动清理缓存并退回人员选择页
	useEffect(() => {
		if (!selectedAssigneeId || overviewLoading || !overview) return;
		const exists = overview.items.some((item) => item.assignee.id === selectedAssigneeId);
		if (!exists) {
			if (typeof window !== "undefined") {
				window.localStorage.removeItem(storageKey(token));
				window.sessionStorage.removeItem(pinSessionKey(token, selectedAssigneeId));
			}
			setSelectedAssigneeId(null);
			setVerifiedPin(false);
		}
	}, [overview, overviewLoading, selectedAssigneeId, token]);

	useEffect(() => {
		if (!selectedAssigneeId) {
			setVerifiedPin(false);
			return;
		}
		if (!meta?.require_member_pin) {
			setVerifiedPin(true);
			return;
		}
		const ok =
			typeof window !== "undefined" &&
			window.sessionStorage.getItem(pinSessionKey(token, selectedAssigneeId)) === "1";
		setVerifiedPin(ok);
	}, [meta?.require_member_pin, selectedAssigneeId, token]);

	const activeAssigneeId =
		selectedAssigneeId && (!meta?.require_member_pin || verifiedPin)
			? selectedAssigneeId
			: null;

	const handleSelectAssignee = (id: string, name: string) => {
		if (meta?.require_member_pin) {
			const alreadyOk =
				typeof window !== "undefined" &&
				window.sessionStorage.getItem(pinSessionKey(token, id)) === "1";
			if (!alreadyOk) {
				setPinPendingAssignee({ id, name });
				return;
			}
		}
		setSelectedAssigneeId(id);
		setVerifiedPin(true);
		if (typeof window !== "undefined") {
			window.localStorage.setItem(storageKey(token), id);
		}
	};

	const handleExitIdentity = () => {
		if (typeof window !== "undefined") {
			window.localStorage.removeItem(storageKey(token));
			if (selectedAssigneeId) {
				window.sessionStorage.removeItem(pinSessionKey(token, selectedAssigneeId));
			}
		}
		setSelectedAssigneeId(null);
		setVerifiedPin(false);
		toast.success("已切换人员");
	};

	if (isLoading) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-paper p-6 text-sm text-muted">
				正在加载填报空间…
			</div>
		);
	}

	if (error || !meta) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-paper p-6">
				<div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 text-center shadow-xs">
					<div className="mx-auto mb-4 inline-flex">
						<Logo size={28} />
					</div>
					<h1 className="font-display text-lg font-semibold text-foreground">
						分享链接已失效或不存在
					</h1>
					<p className="mt-2 text-xs leading-relaxed text-muted">
						请联系管理员获取最新的填报二维码或分享链接，或直接使用手机号登录个人看板。
					</p>
					<Link
						to="/login"
						className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
					>
						前往账号登录
					</Link>
				</div>
			</div>
		);
	}

	if (!meta.unlocked) {
		return (
			<PasscodeGate
				meta={meta}
				submitting={unlock.isPending}
				onUnlock={async (code) => {
					await unlock.mutateAsync(code);
				}}
			/>
		);
	}

	return (
		<div className="min-h-screen bg-paper text-foreground">
			{!activeAssigneeId ? (
				<MemberPickerView
					token={token}
					meta={meta}
					assignees={overview?.items ?? []}
					loading={overviewLoading}
					onPick={handleSelectAssignee}
					onJoined={(id) => {
						if (typeof window !== "undefined") {
							window.localStorage.setItem(storageKey(token), id);
							window.sessionStorage.setItem(pinSessionKey(token, id), "1");
						}
						setSelectedAssigneeId(id);
						setVerifiedPin(true);
					}}
				/>
			) : (
				<MemberBoardView
					token={token}
					meta={meta}
					assigneeId={activeAssigneeId}
					onSwitchIdentity={handleExitIdentity}
				/>
			)}

			<PinVerifyModal
				token={token}
				target={pinPendingAssignee}
				onClose={() => setPinPendingAssignee(null)}
				onVerified={(id) => {
					if (typeof window !== "undefined") {
						window.localStorage.setItem(storageKey(token), id);
						window.sessionStorage.setItem(pinSessionKey(token, id), "1");
					}
					setSelectedAssigneeId(id);
					setVerifiedPin(true);
					setPinPendingAssignee(null);
					toast.success("身份校验通过");
				}}
			/>
		</div>
	);
}

/* ===================== 1. 访问口令门禁 ===================== */

function PasscodeGate({
	meta,
	submitting,
	onUnlock,
}: {
	meta: PublicFormMetaDTO;
	submitting: boolean;
	onUnlock: (code: string) => Promise<void>;
}) {
	const [code, setCode] = useState("");
	const [err, setErr] = useState("");

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!code.trim()) {
			setErr("请输入访问口令");
			return;
		}
		setErr("");
		try {
			await onUnlock(code.trim());
			toast.success("口令验证成功");
		} catch (error) {
			setErr(error instanceof Error ? error.message : "口令不正确，请重试");
		}
	};

	return (
		<div className="flex min-h-screen items-center justify-center bg-paper p-5">
			<div className="w-full max-w-[400px] rounded-2xl border border-line bg-white p-7 shadow-xs">
				<div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
					<Lock className="size-5" />
				</div>
				<h1 className="font-display text-xl font-semibold text-foreground">{meta.title}</h1>
				{meta.description && (
					<p className="mt-1.5 text-xs leading-relaxed text-muted">{meta.description}</p>
				)}
				<form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3">
					<label className="block space-y-1.5">
						<span className="text-xs font-semibold text-ink-2">请输入访问口令</span>
						<input
							type="password"
							value={code}
							onChange={(e) => setCode(e.target.value)}
							placeholder="输入 4–16 位访问口令"
							className="h-10 w-full rounded-lg border border-line bg-paper px-3.5 text-sm outline-none focus:border-brand focus:bg-white"
						/>
					</label>
					{err && <p className="text-xs text-danger">{err}</p>}
					<button
						type="submit"
						disabled={submitting}
						className="h-10 w-full rounded-lg bg-brand text-sm font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "验证中…" : "进入填报空间"}
					</button>
				</form>
				<div className="mt-5 border-t border-line pt-4 text-center text-xs text-muted">
					已有个人账号？{" "}
					<Link to="/login" className="font-medium text-brand hover:underline">
						手机号密码登录
					</Link>
				</div>
			</div>
		</div>
	);
}

/* ===================== 2. 人员选择 / 新建账户进入填报 ===================== */

function MemberPickerView({
	token,
	meta,
	assignees,
	loading,
	onPick,
	onJoined,
}: {
	token: string;
	meta: PublicFormMetaDTO;
	assignees: AssigneeProgressDTO[];
	loading: boolean;
	onPick: (id: string, name: string) => void;
	onJoined: (id: string) => void;
}) {
	const [search, setSearch] = useState("");
	const [joinOpen, setJoinOpen] = useState(false);
	const [joinName, setJoinName] = useState("");
	const [joinLabel, setJoinLabel] = useState("");
	const [joinPhone, setJoinPhone] = useState("");
	const [joinPassword, setJoinPassword] = useState("");
	const [joinPin, setJoinPin] = useState("");
	const joinProject = useJoinPublicProject(token);

	const filtered = useMemo(() => {
		const q = search.trim().toLowerCase();
		if (!q) return assignees;
		return assignees.filter(
			(a) =>
				a.assignee.name.toLowerCase().includes(q) ||
				a.assignee.label.toLowerCase().includes(q),
		);
	}, [assignees, search]);

	const handleJoin = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!joinName.trim()) {
			toast.error("请填写您的姓名");
			return;
		}
		if (joinPassword.trim() && joinPassword.trim().length < 6) {
			toast.error("登录密码至少 6 位");
			return;
		}
		try {
			const created = await joinProject.mutateAsync({
				name: joinName.trim(),
				label: joinLabel.trim() || undefined,
				phone: joinPhone.trim() || undefined,
				password: joinPassword.trim() || undefined,
				pin_code: joinPin.trim() || undefined,
			});
			toast.success(`欢迎加入「${meta.title}」，账户已同步至管理员用户列表`);
			onJoined(created.id);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "新建账户失败");
		}
	};

	return (
		<div className="flex min-h-screen flex-col bg-paper">
			{/* 简洁顶部品牌栏 */}
			<header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
				<div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
					<div className="flex min-w-0 items-center gap-2">
						<Logo size={24} />
						<span className="hidden rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-deep sm:inline-block">
							任务进度填报
						</span>
					</div>
					<Link
						to="/login"
						className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-3 text-xs font-medium text-foreground transition hover:bg-paper"
					>
						<span>账号登录</span>
						<ArrowRight className="size-3.5 text-muted" />
					</Link>
				</div>
			</header>

			<main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 md:py-10">
				<div className="rounded-2xl border border-line bg-white p-5 shadow-xs md:p-7">
					{/* 空间标题与说明 */}
					<div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-5">
						<div className="min-w-0">
							<div className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-deep">
								<Users className="size-3" />
								<span>扫码快速填报入口</span>
							</div>
							<h1 className="mt-2 font-display text-xl font-bold text-foreground md:text-2xl">
								{meta.title}
							</h1>
							<p className="mt-1 text-xs leading-relaxed text-muted">
								{meta.description ||
									"选择您的姓名进入个人任务看板；如不在名单中，可点击下方「新建账户」快速加入并开始填报。"}
							</p>
						</div>
						{meta.status === "closed" && (
							<span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
								已归档（只读）
							</span>
						)}
					</div>

					{/* 第一步：选择已有姓名 */}
					<div className="mt-5">
						<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
							<h2 className="text-sm font-semibold text-foreground">
								选择您的姓名进入填报
								{assignees.length > 0 && (
									<span className="num ml-1.5 text-xs font-normal text-muted">
										（共 {assignees.length} 人）
									</span>
								)}
							</h2>
							{assignees.length > 0 && (
								<label className="relative block sm:w-56">
									<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
									<input
										value={search}
										onChange={(e) => setSearch(e.target.value)}
										placeholder="搜索姓名或部门…"
										className="h-9 w-full rounded-lg border border-line bg-paper pr-3 pl-8 text-xs text-foreground outline-none focus:border-brand focus:bg-white"
									/>
								</label>
							)}
						</div>

						{loading ? (
							<div className="py-10 text-center text-xs text-muted">
								正在加载人员名单…
							</div>
						) : filtered.length === 0 ? (
							<div className="mt-3 rounded-xl border border-dashed border-line bg-paper px-4 py-8 text-center text-xs text-muted">
								{assignees.length === 0
									? "当前暂无预设人员，请点击下方「新建账户并进入填报」直接加入。"
									: "未找到匹配的人员姓名，您可以清除搜索或直接新建账户。"}
							</div>
						) : (
							<div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
								{filtered.map((a) => {
									const total = a.progress.total;
									const done = a.progress.rectified;
									const pct = total > 0 ? Math.round((done * 100) / total) : 0;
									return (
										<button
											key={a.assignee.id}
											type="button"
											onClick={() => onPick(a.assignee.id, a.assignee.name)}
											className="group flex items-center gap-3 rounded-xl border border-line bg-paper/60 px-3.5 py-3 text-left transition hover:border-brand/50 hover:bg-brand-soft/35"
										>
											<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-sm font-bold text-brand-deep transition group-hover:bg-brand group-hover:text-white">
												{a.assignee.name.slice(0, 1)}
											</span>
											<div className="min-w-0 flex-1">
												<div className="flex items-center gap-1.5">
													<span className="truncate text-sm font-semibold text-foreground">
														{a.assignee.name}
													</span>
													{a.assignee.label && (
														<span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">
															{a.assignee.label}
														</span>
													)}
												</div>
												<div className="mt-1.5 flex items-center gap-2">
													<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
														<div
															className={cn(
																"h-full rounded-full transition-all",
																pct >= 100 && total > 0
																	? "bg-st-ok"
																	: "bg-brand",
															)}
															style={{ width: `${pct}%` }}
														/>
													</div>
													<span className="num shrink-0 text-[11px] font-medium text-muted">
														{total > 0
															? `${done}/${total} 完成`
															: "暂无任务"}
													</span>
												</div>
											</div>
											<ArrowRight className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-brand" />
										</button>
									);
								})}
							</div>
						)}
					</div>

					{/* 第二步：新建账户并自动同步至当前管理员用户列表 */}
					{meta.allow_self_join && meta.status !== "closed" && (
						<div className="mt-6 border-t border-line pt-5">
							{!joinOpen ? (
								<button
									type="button"
									onClick={() => setJoinOpen(true)}
									className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand/50 bg-brand-soft/40 text-xs font-semibold text-brand-deep transition hover:bg-brand-soft"
								>
									<UserPlus className="size-4" />
									<span>名单里没有我？新建账户并进入填报</span>
								</button>
							) : (
								<form
									onSubmit={(e) => void handleJoin(e)}
									className="space-y-3.5 rounded-xl border border-line bg-paper/70 p-4 text-xs"
								>
									<div className="flex items-center justify-between">
										<div>
											<h3 className="text-sm font-semibold text-foreground">
												新建账户并进入填报
											</h3>
											<p className="mt-0.5 text-[11px] text-muted">
												创建后将自动加入当前管理员的用户列表，填写手机号后也可用于登录个人看板。
											</p>
										</div>
										<button
											type="button"
											onClick={() => setJoinOpen(false)}
											aria-label="收起新建账户表单"
											className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-foreground"
										>
											<X className="size-4" />
										</button>
									</div>
									<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<label className="block space-y-1">
											<span className="font-semibold text-ink-2">姓名 *</span>
											<input
												type="text"
												required
												value={joinName}
												onChange={(e) => setJoinName(e.target.value)}
												placeholder="请输入您的真实姓名"
												className="h-9 w-full rounded-lg border border-line bg-white px-3 outline-none focus:border-brand"
											/>
										</label>
										<label className="block space-y-1">
											<span className="font-semibold text-ink-2">
												部门 / 岗位（选填）
											</span>
											<input
												type="text"
												value={joinLabel}
												onChange={(e) => setJoinLabel(e.target.value)}
												placeholder="例如：研发部 / 运营组"
												className="h-9 w-full rounded-lg border border-line bg-white px-3 outline-none focus:border-brand"
											/>
										</label>
										<label className="block space-y-1">
											<span className="font-semibold text-ink-2">
												手机号（选填，用于账号登录）
											</span>
											<input
												type="tel"
												value={joinPhone}
												onChange={(e) => setJoinPhone(e.target.value)}
												placeholder="填写后可用手机号登录个人看板"
												className="num h-9 w-full rounded-lg border border-line bg-white px-3 outline-none focus:border-brand"
											/>
										</label>
										<label className="block space-y-1">
											<span className="font-semibold text-ink-2">
												登录密码（选填，默认 123456）
											</span>
											<input
												type="password"
												value={joinPassword}
												onChange={(e) => setJoinPassword(e.target.value)}
												placeholder="留空默认 123456（至少 6 位）"
												className="h-9 w-full rounded-lg border border-line bg-white px-3 outline-none focus:border-brand"
											/>
										</label>
										{meta.require_member_pin && (
											<label className="block space-y-1 sm:col-span-2">
												<span className="font-semibold text-ink-2">
													设置个人核验口令（PIN，选填）
												</span>
												<input
													type="text"
													maxLength={8}
													value={joinPin}
													onChange={(e) => setJoinPin(e.target.value)}
													placeholder="留空则默认使用手机后 4 位"
													className="h-9 w-full rounded-lg border border-line bg-white px-3 outline-none focus:border-brand"
												/>
											</label>
										)}
									</div>
									<div className="flex justify-end gap-2 pt-1">
										<button
											type="button"
											onClick={() => setJoinOpen(false)}
											className="h-9 rounded-lg border border-line bg-white px-4 font-medium text-ink-2 hover:bg-paper"
										>
											取消
										</button>
										<button
											type="submit"
											disabled={joinProject.isPending}
											className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
										>
											{joinProject.isPending ? "创建中…" : "确认创建并进入"}
										</button>
									</div>
								</form>
							)}
						</div>
					)}
				</div>
			</main>
		</div>
	);
}

/* ===================== 3. 防误点 PIN / 手机尾号轻校验弹窗 ===================== */

function PinVerifyModal({
	token,
	target,
	onClose,
	onVerified,
}: {
	token: string;
	target: { id: string; name: string } | null;
	onClose: () => void;
	onVerified: (assigneeId: string) => void;
}) {
	const [pin, setPin] = useState("");
	const [err, setErr] = useState("");
	const verify = useVerifyPublicPin(token);

	useEffect(() => {
		if (!target) {
			setPin("");
			setErr("");
		}
	}, [target]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!target || !pin.trim()) {
			setErr("请输入校验口令或手机后 4 位");
			return;
		}
		setErr("");
		try {
			await verify.mutateAsync({ assigneeId: target.id, pin: pin.trim() });
			onVerified(target.id);
		} catch (error) {
			setErr(error instanceof Error ? error.message : "校验口令不正确");
		}
	};

	return (
		<Sheet
			open={Boolean(target)}
			onClose={onClose}
			ariaLabel="身份轻校验"
			side="center"
			width={380}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-line px-5 py-4">
				<div className="flex items-center gap-2">
					<KeyRound className="size-4 text-brand" />
					<h3 className="font-display text-base font-semibold">
						核验身份 · {target?.name}
					</h3>
				</div>
				<button
					type="button"
					onClick={onClose}
					className="flex size-7 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-5 text-xs">
				<p className="text-muted">
					该空间开启了防误点校验，请输入您的个人 PIN 码或预留手机号后 4 位。
				</p>
				<input
					type="password"
					value={pin}
					onChange={(e) => setPin(e.target.value)}
					placeholder="请输入 PIN 或手机后 4 位"
					className="h-10 w-full rounded-lg border border-line bg-paper px-3.5 text-sm outline-none focus:border-brand focus:bg-white"
				/>
				{err && <p className="text-danger">{err}</p>}
				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={verify.isPending}
						className="h-9 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{verify.isPending ? "核验中…" : "确认进入"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

/* ===================== 4. 个人任务填报看板（任务清单 + 甘特图） ===================== */

function MemberBoardView({
	token,
	meta,
	assigneeId,
	onSwitchIdentity,
}: {
	token: string;
	meta: PublicFormMetaDTO;
	assigneeId: string;
	onSwitchIdentity: () => void;
}) {
	const { data, isLoading } = usePublicAssigneeIssues(token, assigneeId, true);
	const createBatch = usePublicCreateTasksBatch(token, assigneeId);
	const updateSelf = usePublicUpdateSelfTask(token, assigneeId);
	const deleteSelf = usePublicDeleteSelfTask(token, assigneeId);
	const submitProgress = usePublicSubmitTaskProgress(token, assigneeId);

	const [view, setView] = useState<"list" | "gantt">("list");
	const [statusFilter, setStatusFilter] = useState<TaskCompletionFilter>("all");
	const [search, setSearch] = useState("");
	const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
	const [composerOpen, setComposerOpen] = useState(false);
	const [editingTask, setEditingTask] = useState<IssueDTO | null>(null);

	const tasks = data?.issues ?? [];
	const assignee = data?.assignee;
	const closed = meta.status === "closed";

	const warnDays = meta.warn_days_before ?? 5;
	const urgentDays = meta.urgent_days_before ?? 2;
	const avgPct = useMemo(() => computeAverageProgress(tasks), [tasks]);

	const counts = useMemo(() => {
		const map: Record<TaskCompletionFilter, number> = {
			all: tasks.length,
			pending: 0,
			in_progress: 0,
			completed: 0,
			rejected: 0,
		};
		for (const t of tasks) {
			map[getTaskCompletionState(t)] += 1;
		}
		return map;
	}, [tasks]);

	const riskCount = useMemo(
		() =>
			tasks.filter((t) => {
				const al = computeTaskAlert(t, warnDays, urgentDays);
				return (
					al.level === "overdue" ||
					al.level === "red" ||
					al.level === "yellow" ||
					t.status === "rejected"
				);
			}).length,
		[tasks, warnDays, urgentDays],
	);

	const filteredTasks = useMemo(() => {
		const q = search.trim().toLowerCase();
		return tasks.filter((t) => {
			if (statusFilter !== "all" && getTaskCompletionState(t) !== statusFilter) {
				return false;
			}
			if (
				q &&
				!getIssueDisplayTitle(t).toLowerCase().includes(q) &&
				!t.description.toLowerCase().includes(q)
			) {
				return false;
			}
			return true;
		});
	}, [tasks, statusFilter, search]);

	const activeTask = useMemo(
		() => tasks.find((t) => t.id === activeTaskId) ?? null,
		[tasks, activeTaskId],
	);

	const { data: activeLogs = [], isLoading: logsLoading } = usePublicTaskLogs(
		token,
		activeTask?.id ?? null,
	);

	const uploadUrl = `/api/v1/public/forms/${token}/media`;

	const handleAddSelfTasks = async (items: MultiTaskOutputItem[]) => {
		try {
			await createBatch.mutateAsync(
				items.map((it) => ({
					title: it.title,
					description: it.description,
					photo_ids: it.photo_ids,
					start_at: it.start_at,
					due_at: it.due_at,
				})),
			);
			setComposerOpen(false);
			toast.success(`已添加 ${items.length} 条任务`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "添加任务失败");
		}
	};

	const handleSubmitProgress = async (pct: number, note: string, photoIds: string[]) => {
		if (!activeTask) return;
		try {
			await submitProgress.mutateAsync({
				issueId: activeTask.id,
				progress_pct: pct,
				note,
				photo_ids: photoIds,
			});
			toast.success(`进度已更新为 ${pct}%`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交进度失败");
		}
	};

	const handleDeleteSelf = async (task: IssueDTO) => {
		try {
			await deleteSelf.mutateAsync(task.id);
			setActiveTaskId(null);
			toast.success("已删除自建任务");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除任务失败");
		}
	};

	return (
		<div className="flex min-h-screen flex-col bg-paper">
			{/* 吸顶顶栏（简洁明了，移动端友好） */}
			<header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
				<div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 md:px-7">
					<div className="flex min-w-0 items-center gap-2.5">
						<LogoMark size={24} />
						<div className="min-w-0">
							<div className="flex flex-wrap items-center gap-2">
								<h1 className="truncate font-display text-base font-bold text-foreground sm:text-lg">
									{meta.title}
								</h1>
								{assignee && (
									<span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
										{assignee.name}
										{assignee.label ? ` · ${assignee.label}` : ""}
									</span>
								)}
							</div>
						</div>
					</div>
					<div className="flex items-center gap-2">
						{!closed && (
							<button
								type="button"
								onClick={() => setComposerOpen(true)}
								className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								<span>给自己添加任务</span>
							</button>
						)}
						<button
							type="button"
							onClick={onSwitchIdentity}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink-2 transition hover:bg-paper"
						>
							<LogOut className="size-3.5" />
							<span>切换人员</span>
						</button>
					</div>
				</div>
			</header>

			<div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 md:px-7">
				{closed && (
					<div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
						该填报空间已关闭归档，当前仅支持查看任务与历史进度记录。
					</div>
				)}

				{/* 顶部 4 项个人核心指标卡 */}
				<section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
					<div className="rounded-xl border border-line bg-white px-4 py-3 shadow-xs">
						<div className="text-[11px] font-medium text-muted">参与任务数</div>
						<div className="num mt-1 font-display text-2xl font-bold text-foreground">
							{counts.all}
						</div>
					</div>
					<div className="rounded-xl border border-line bg-white px-4 py-3 shadow-xs">
						<div className="text-[11px] font-medium text-muted">进行中 / 待办</div>
						<div className="mt-1 flex items-baseline gap-1.5">
							<span className="num font-display text-2xl font-bold text-brand">
								{counts.in_progress + counts.pending}
							</span>
							<span className="num text-[11px] text-muted">
								已完成 {counts.completed}
							</span>
						</div>
					</div>
					<div className="rounded-xl border border-line bg-white px-4 py-3 shadow-xs">
						<div className="text-[11px] font-medium text-muted">超期 / 预警 / 驳回</div>
						<div
							className={cn(
								"num mt-1 font-display text-2xl font-bold",
								riskCount > 0 ? "text-st-rej" : "text-foreground",
							)}
						>
							{riskCount}
						</div>
					</div>
					<div className="rounded-xl border border-line bg-white px-4 py-3 shadow-xs">
						<div className="text-[11px] font-medium text-muted">我的平均进度</div>
						<div className="mt-1 flex items-center gap-2">
							<span className="num font-display text-2xl font-bold text-brand">
								{avgPct}%
							</span>
							<div className="h-2 flex-1 overflow-hidden rounded-full bg-mist">
								<div
									className={cn(
										"h-full rounded-full transition-all duration-300",
										avgPct >= 100 && counts.all > 0 ? "bg-st-ok" : "bg-brand",
									)}
									style={{ width: `${avgPct}%` }}
								/>
							</div>
						</div>
					</div>
				</section>

				{/* 视图切换 + 搜索 + 完成状态筛选 */}
				<div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex flex-wrap items-center gap-1.5">
						{STATUS_TABS.map((tab) => (
							<button
								key={tab.key}
								type="button"
								onClick={() => setStatusFilter(tab.key)}
								className={cn(
									"inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition",
									statusFilter === tab.key
										? "border-brand/40 bg-brand-soft font-semibold text-brand-deep"
										: "border-line bg-white text-muted hover:bg-paper-2 hover:text-foreground",
								)}
							>
								<span>{tab.label}</span>
								<span className="num font-bold">{counts[tab.key]}</span>
							</button>
						))}
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<label className="relative block flex-1 sm:w-48 sm:flex-none">
							<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
							<input
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="搜索我的任务…"
								className="h-9 w-full rounded-lg border border-line bg-white pr-7 pl-8 text-xs text-foreground outline-none focus:border-brand"
							/>
							{search && (
								<button
									type="button"
									onClick={() => setSearch("")}
									aria-label="清除搜索"
									className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-foreground"
								>
									<X className="size-3.5" />
								</button>
							)}
						</label>

						<div className="inline-flex rounded-lg border border-line bg-white p-0.5">
							<button
								type="button"
								onClick={() => setView("list")}
								className={cn(
									"inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition",
									view === "list"
										? "bg-brand text-white"
										: "text-ink-2 hover:bg-paper-2",
								)}
							>
								<ListChecks className="size-3.5" />
								<span>任务清单</span>
							</button>
							<button
								type="button"
								onClick={() => setView("gantt")}
								className={cn(
									"inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition",
									view === "gantt"
										? "bg-brand text-white"
										: "text-ink-2 hover:bg-paper-2",
								)}
							>
								<GanttChart className="size-3.5" />
								<span>甘特图</span>
							</button>
						</div>
					</div>
				</div>

				{/* 内容区域 */}
				<main className="mt-4 flex-1 pb-12">
					{isLoading ? (
						<div className="rounded-2xl border border-line bg-white p-12 text-center text-xs text-muted">
							正在加载任务…
						</div>
					) : filteredTasks.length === 0 ? (
						<div className="rounded-2xl border border-dashed border-line bg-white p-12 text-center">
							<p className="text-sm font-medium text-foreground">
								{tasks.length === 0
									? "当前还没有分配给您的任务"
									: "没有符合筛选条件的任务"}
							</p>
							{!closed && tasks.length === 0 && (
								<button
									type="button"
									onClick={() => setComposerOpen(true)}
									className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
								>
									<Plus className="size-4" />
									<span>给自己添加第一条任务</span>
								</button>
							)}
						</div>
					) : view === "gantt" ? (
						<div className="rounded-2xl border border-line bg-white p-4 shadow-xs">
							<ProjectGanttChart
								tasks={filteredTasks}
								groupByMember={false}
								projectWarnDays={warnDays}
								projectUrgentDays={urgentDays}
								activeTaskId={activeTaskId}
								onSelectTask={(t) => setActiveTaskId(t.id)}
							/>
						</div>
					) : (
						<div className="overflow-hidden rounded-2xl border border-line bg-white shadow-xs">
							<div className="divide-y divide-line">
								{filteredTasks.map((t) => {
									const pct = getTaskProgressPct(t);
									const alert = computeTaskAlert(t, warnDays, urgentDays);
									const startISO = extractISODate(t.start_at);
									const dueISO = extractISODate(t.due_at);
									const days =
										startISO && dueISO
											? calcDurationDays(startISO, dueISO)
											: null;
									const isSelf = t.created_by_role === "member";
									const statusKey = getTaskCompletionState(t);

									return (
										<button
											key={t.id}
											type="button"
											onClick={() => setActiveTaskId(t.id)}
											className="flex w-full flex-col gap-3 px-4 py-3.5 text-left transition hover:bg-paper md:flex-row md:items-center md:justify-between"
										>
											<div className="min-w-0 flex-1 space-y-1">
												<div className="flex flex-wrap items-center gap-2">
													<span className="truncate text-sm font-semibold text-foreground">
														{getIssueDisplayTitle(t)}
													</span>
													<span
														className={cn(
															"rounded-md px-1.5 py-0.5 text-[11px] font-medium",
															isSelf
																? "bg-brand-soft text-brand-deep"
																: "bg-slate-100 text-slate-600",
														)}
													>
														{isSelf ? "本人自建" : "管理员指派"}
													</span>
													{statusKey === "rejected" && (
														<span className="rounded-md bg-st-rej-soft px-1.5 py-0.5 text-[11px] font-medium text-st-rej-fg">
															已驳回
														</span>
													)}
													{t.original_photos.length > 0 && (
														<span className="inline-flex items-center gap-0.5 text-[11px] text-muted">
															<ImageIcon className="size-3" />
															{t.original_photos.length}
														</span>
													)}
												</div>
												<div className="flex flex-wrap items-center gap-2.5 text-xs text-muted">
													<span className="num">
														{startISO && dueISO
															? `${startISO} ~ ${dueISO}（${days}天）`
															: dueISO
																? `截止 ${dueISO}`
																: "未设排期"}
													</span>
													{alert.level !== "normal" &&
														alert.level !== "completed" && (
															<span
																className={cn(
																	"rounded-full px-2 py-0.5 text-[11px] font-medium",
																	alert.level === "yellow"
																		? "bg-st-part-soft text-st-part-fg"
																		: "bg-st-rej-soft text-st-rej-fg",
																)}
															>
																{alert.label}
															</span>
														)}
												</div>
											</div>

											<div className="flex shrink-0 items-center justify-between gap-3 md:justify-end">
												<div className="w-32">
													<div className="mb-1 flex items-center justify-between text-[11px]">
														<span className="text-muted">完成度</span>
														<span className="num font-semibold text-foreground">
															{pct}%
														</span>
													</div>
													<div className="h-1.5 overflow-hidden rounded-full bg-mist">
														<div
															className={cn(
																"h-full rounded-full transition-all",
																pct >= 100
																	? "bg-st-ok"
																	: "bg-brand",
															)}
															style={{ width: `${pct}%` }}
														/>
													</div>
												</div>
												<span className="shrink-0 rounded-lg bg-brand-soft px-3 py-1.5 text-xs font-semibold text-brand-deep">
													{closed ? "查看" : "填报进度"}
												</span>
											</div>
										</button>
									);
								})}
							</div>
						</div>
					)}
				</main>
			</div>

			{/* 任务进度填报抽屉 */}
			<TaskProgressDrawer
				task={activeTask}
				open={Boolean(activeTask)}
				onClose={() => setActiveTaskId(null)}
				viewerRole="member"
				uploadUrl={uploadUrl}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				logs={activeLogs}
				logsLoading={logsLoading}
				submittingProgress={submitProgress.isPending}
				onSubmitProgress={closed ? undefined : handleSubmitProgress}
				onEdit={
					!closed && activeTask?.created_by_role === "member"
						? (t) => setEditingTask(t)
						: undefined
				}
				onDelete={
					!closed && activeTask?.created_by_role === "member"
						? (t) => void handleDeleteSelf(t)
						: undefined
				}
			/>

			{/* 多任务「给自己添加任务」抽屉 */}
			<MultiTaskComposerSheet
				open={composerOpen}
				onClose={() => setComposerOpen(false)}
				mode="member"
				uploadUrl={uploadUrl}
				memberDisplayName={assignee?.name || "本人"}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				submitting={createBatch.isPending}
				onSubmit={handleAddSelfTasks}
			/>

			{/* 编辑本人自建任务弹窗 */}
			<EditSingleTaskModal
				open={Boolean(editingTask)}
				onClose={() => setEditingTask(null)}
				task={editingTask}
				mode="member"
				uploadUrl={uploadUrl}
				projectWarnDays={warnDays}
				projectUrgentDays={urgentDays}
				submitting={updateSelf.isPending}
				onSave={async (payload) => {
					if (!editingTask) return;
					try {
						await updateSelf.mutateAsync({
							issueId: editingTask.id,
							title: payload.title,
							description: payload.description,
							photo_ids: payload.photo_ids,
							start_at: payload.start_at,
							due_at: payload.due_at,
						});
						setEditingTask(null);
						toast.success("自建任务已更新");
					} catch (err) {
						toast.error(err instanceof Error ? err.message : "保存失败");
					}
				}}
			/>
		</div>
	);
}
