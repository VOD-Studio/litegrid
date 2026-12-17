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
import { Sheet } from "@shared/ui/Sheet";
import { Link } from "@tanstack/react-router";
import {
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
 * 免登录二维码 / 分享链接项目工作台（/p/$token）：
 * 1. 若设访问口令则先解锁；
 * 2. 选择已有成员或自助加入任务组（开启轻校验时核验 4 位 PIN / 手机尾号）；
 * 3. 进入个人看板：默认展示「任务清单」（支持完成状态筛选）与「甘特图」切换，
 *    支持批量给自己添加任务、滑动条+手填百分比+上传照片填报进度、仅可编辑本人自建任务，不展示「提醒规则」。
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
		toast.success("已切换身份");
	};

	if (isLoading) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-paper p-6 text-sm text-muted">
				正在加载项目空间…
			</div>
		);
	}

	if (error || !meta) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-paper p-6">
				<div className="w-full max-w-md rounded-2xl border border-[#e7ebf0] bg-white p-8 text-center shadow-[var(--shadow-soft)]">
					<h1 className="font-display text-xl font-semibold">链接不可用或项目已删除</h1>
					<p className="mt-2 text-xs text-muted">
						请联系项目管理员确认最新的分享链接或二维码。
					</p>
					<Link
						to="/login"
						className="mt-5 inline-flex h-9 items-center rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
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
			<div className="w-full max-w-[400px] rounded-2xl border border-[#e7ebf0] bg-white p-7 shadow-[var(--shadow-soft)]">
				<div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand">
					<Lock className="size-5" />
				</div>
				<h1 className="font-display text-xl font-semibold">{meta.title}</h1>
				{meta.description && (
					<p className="mt-1.5 text-xs leading-relaxed text-muted">{meta.description}</p>
				)}
				<form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3">
					<label className="block space-y-1.5">
						<span className="text-xs font-semibold text-ink-2">请输入项目访问口令</span>
						<input
							type="password"
							value={code}
							onChange={(e) => setCode(e.target.value)}
							placeholder="输入 4–16 位访问口令"
							className="h-10 w-full rounded-xl bg-paper-2 px-3.5 text-sm outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					{err && <p className="text-xs text-danger">{err}</p>}
					<button
						type="submit"
						disabled={submitting}
						className="h-10 w-full rounded-xl bg-brand text-sm font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "验证中…" : "进入项目任务组"}
					</button>
				</form>
				<div className="mt-5 border-t border-[#eef1f5] pt-4 text-center text-xs text-muted">
					已有系统账号？{" "}
					<Link to="/login" className="font-medium text-brand hover:underline">
						账号密码登录
					</Link>
				</div>
			</div>
		</div>
	);
}

/* ===================== 2. 成员身份选择 / 自助加入任务组 ===================== */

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
		try {
			const created = await joinProject.mutateAsync({
				name: joinName.trim(),
				label: joinLabel.trim() || undefined,
				phone: joinPhone.trim() || undefined,
				pin_code: joinPin.trim() || undefined,
			});
			toast.success(`欢迎加入「${meta.title}」`);
			onJoined(created.id);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "加入任务组失败");
		}
	};

	return (
		<div className="mx-auto max-w-2xl px-4 py-8 md:py-12">
			<div className="rounded-2xl border border-[#e7ebf0] bg-white p-6 shadow-[var(--shadow-soft)] md:p-8">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-deep">
							<Users className="size-3" />
							项目任务协作空间
						</span>
						<h1 className="mt-2 font-display text-2xl font-semibold">{meta.title}</h1>
						{meta.description && (
							<p className="mt-1.5 text-xs leading-relaxed text-muted">
								{meta.description}
							</p>
						)}
					</div>
					{meta.status === "closed" && (
						<span className="rounded-lg bg-paper-2 px-2.5 py-1 text-xs font-medium text-muted">
							项目已归档（只读）
						</span>
					)}
				</div>

				<div className="mt-6">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="text-sm font-semibold">请选择您的姓名进入个人看板</h2>
						{assignees.length > 6 && (
							<label className="flex h-8 w-44 items-center gap-1.5 rounded-lg bg-paper-2 px-2.5 text-muted focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]">
								<Search className="size-3.5 shrink-0" />
								<input
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder="搜索姓名…"
									className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
								/>
							</label>
						)}
					</div>

					{loading ? (
						<div className="py-10 text-center text-xs text-muted">
							正在加载成员列表…
						</div>
					) : filtered.length === 0 ? (
						<div className="mt-3 rounded-xl border border-dashed border-[#dde2e9] bg-paper px-4 py-8 text-center text-xs text-muted">
							{assignees.length === 0
								? "暂未预设项目成员，请点击下方加入任务组。"
								: "未找到匹配的成员姓名。"}
						</div>
					) : (
						<div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							{filtered.map((a) => (
								<button
									key={a.assignee.id}
									type="button"
									onClick={() => onPick(a.assignee.id, a.assignee.name)}
									className="flex items-center justify-between rounded-xl border border-[#e7ebf0] bg-paper/50 px-4 py-3 text-left transition hover:border-brand/50 hover:bg-brand-soft/40"
								>
									<div className="min-w-0">
										<div className="truncate text-sm font-semibold text-foreground">
											{a.assignee.name}
										</div>
										{a.assignee.label && (
											<div className="truncate text-[11px] text-muted">
												{a.assignee.label}
											</div>
										)}
									</div>
									<div className="shrink-0 text-right">
										<div className="num text-xs font-semibold text-brand-deep">
											{a.progress.rectified}/{a.progress.total} 已完成
										</div>
										<div className="text-[11px] text-muted">点击进入 →</div>
									</div>
								</button>
							))}
						</div>
					)}
				</div>

				{meta.allow_self_join && meta.status !== "closed" && (
					<div className="mt-6 border-t border-[#eef1f5] pt-5">
						{!joinOpen ? (
							<button
								type="button"
								onClick={() => setJoinOpen(true)}
								className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand/50 bg-brand-soft/40 text-xs font-semibold text-brand-deep transition hover:bg-brand-soft"
							>
								<UserPlus className="size-4" />
								名单里没有我？自主加入此任务组
							</button>
						) : (
							<form
								onSubmit={(e) => void handleJoin(e)}
								className="space-y-3 rounded-xl border border-[#e7ebf0] bg-paper p-4 text-xs"
							>
								<div className="flex items-center justify-between">
									<span className="font-semibold text-foreground">
										自主加入任务组
									</span>
									<button
										type="button"
										onClick={() => setJoinOpen(false)}
										className="text-muted hover:text-foreground"
									>
										<X className="size-4" />
									</button>
								</div>
								<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
									<label className="block space-y-1">
										<span className="font-medium text-ink-2">姓名 *</span>
										<input
											type="text"
											required
											value={joinName}
											onChange={(e) => setJoinName(e.target.value)}
											placeholder="例如：张明"
											className="h-9 w-full rounded-lg bg-white px-3 outline-none shadow-[inset_0_0_0_1px_#dde2e9] focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
										/>
									</label>
									<label className="block space-y-1">
										<span className="font-medium text-ink-2">部门 / 岗位</span>
										<input
											type="text"
											value={joinLabel}
											onChange={(e) => setJoinLabel(e.target.value)}
											placeholder="可选，如：前端组"
											className="h-9 w-full rounded-lg bg-white px-3 outline-none shadow-[inset_0_0_0_1px_#dde2e9] focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
										/>
									</label>
									<label className="block space-y-1">
										<span className="font-medium text-ink-2">
											手机号（可选）
										</span>
										<input
											type="tel"
											value={joinPhone}
											onChange={(e) => setJoinPhone(e.target.value)}
											placeholder="用于联系或防误点核验"
											className="h-9 w-full rounded-lg bg-white px-3 outline-none shadow-[inset_0_0_0_1px_#dde2e9] focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
										/>
									</label>
									{meta.require_member_pin && (
										<label className="block space-y-1">
											<span className="font-medium text-ink-2">
												设置 4 位个人口令（PIN）
											</span>
											<input
												type="text"
												maxLength={8}
												value={joinPin}
												onChange={(e) => setJoinPin(e.target.value)}
												placeholder="留空则默认用手机尾号"
												className="h-9 w-full rounded-lg bg-white px-3 outline-none shadow-[inset_0_0_0_1px_#dde2e9] focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
											/>
										</label>
									)}
								</div>
								<div className="flex justify-end gap-2 pt-1">
									<button
										type="button"
										onClick={() => setJoinOpen(false)}
										className="h-8 rounded-lg bg-white px-3 text-ink-2 shadow-[inset_0_0_0_1px_#dde2e9]"
									>
										取消
									</button>
									<button
										type="submit"
										disabled={joinProject.isPending}
										className="h-8 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
									>
										{joinProject.isPending ? "加入中…" : "确认加入"}
									</button>
								</div>
							</form>
						)}
					</div>
				)}

				<div className="mt-6 flex items-center justify-between border-t border-[#eef1f5] pt-4 text-xs text-muted">
					<span>免登录协作模式</span>
					<Link to="/login" className="font-medium text-brand hover:underline">
						使用统一账号登录 →
					</Link>
				</div>
			</div>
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
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-5 py-4">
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
					该项目开启了防误点校验，请输入您的个人 PIN 码或预留手机号后 4 位。
				</p>
				<input
					type="password"
					value={pin}
					onChange={(e) => setPin(e.target.value)}
					placeholder="请输入 PIN 或手机后 4 位"
					className="h-10 w-full rounded-xl bg-paper-2 px-3.5 text-sm outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
				/>
				{err && <p className="text-danger">{err}</p>}
				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={verify.isPending}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{verify.isPending ? "核验中…" : "确认进入"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

/* ===================== 4. 免登录个人项目看板（默认任务清单 + 甘特图） ===================== */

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

	const [view, setView] = useState<"list" | "gantt">("list"); // 默认任务清单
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
		<div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-6 md:px-8">
			{/* 顶部标题与操作栏 */}
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<div className="flex flex-wrap items-center gap-2">
						<h1 className="font-display text-2xl font-semibold">{meta.title}</h1>
						{assignee && (
							<span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
								{assignee.name}
								{assignee.label ? ` · ${assignee.label}` : ""}
							</span>
						)}
					</div>
					{meta.description && (
						<p className="mt-1 text-xs text-muted">{meta.description}</p>
					)}
				</div>
				<div className="flex items-center gap-2">
					{!closed && (
						<button
							type="button"
							onClick={() => setComposerOpen(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-deep"
						>
							<Plus className="size-4" />
							给自己添加任务
						</button>
					)}
					<button
						type="button"
						onClick={onSwitchIdentity}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-medium text-ink-2 shadow-[inset_0_0_0_1px_#dde2e9] transition hover:bg-paper-2"
					>
						<LogOut className="size-3.5" />
						切换身份
					</button>
				</div>
			</header>

			{closed && (
				<div className="mt-4 rounded-xl border border-[#edd28f] bg-st-part-soft px-4 py-2.5 text-xs text-st-part-fg">
					该项目已关闭归档，当前仅支持查看任务与历史进度记录。
				</div>
			)}

			{/* 个人总体进度条 */}
			<section className="mt-5 rounded-2xl border border-[#e7ebf0] bg-white p-4 shadow-xs">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-baseline gap-3">
						<span className="text-xs font-semibold text-muted">我的平均完成率</span>
						<span className="num font-display text-2xl font-bold text-brand">
							{avgPct}%
						</span>
					</div>
					<div className="flex flex-wrap items-center gap-3 text-xs text-muted">
						<span>
							共 <strong className="num text-foreground">{counts.all}</strong> 项
						</span>
						<span>
							已完成 <strong className="num text-st-ok-fg">{counts.completed}</strong>
						</span>
						<span>
							进行中{" "}
							<strong className="num text-brand-deep">{counts.in_progress}</strong>
						</span>
						<span>
							未开始 <strong className="num text-foreground">{counts.pending}</strong>
						</span>
					</div>
				</div>
				<div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-paper-2">
					<div
						className="h-full rounded-full bg-brand transition-all duration-300"
						style={{ width: `${avgPct}%` }}
					/>
				</div>
			</section>

			{/* 视图切换 + 搜索 + 完成状态筛选 */}
			<div className="mt-4 flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-1.5">
					{STATUS_TABS.map((tab) => (
						<button
							key={tab.key}
							type="button"
							onClick={() => setStatusFilter(tab.key)}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition",
								statusFilter === tab.key
									? "bg-brand text-white"
									: "bg-white text-ink-2 shadow-[inset_0_0_0_1px_#e2e6ec] hover:bg-paper-2",
							)}
						>
							{tab.label}
							<span className="num opacity-80">{counts[tab.key]}</span>
						</button>
					))}
				</div>

				<div className="flex items-center gap-2">
					<label className="flex h-8 w-48 items-center gap-1.5 rounded-xl bg-white px-2.5 text-muted shadow-[inset_0_0_0_1px_#e2e6ec] focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]">
						<Search className="size-3.5 shrink-0" />
						<input
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							placeholder="搜索我的任务…"
							className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
						/>
						{search && (
							<button
								type="button"
								onClick={() => setSearch("")}
								aria-label="清除搜索"
							>
								<X className="size-3.5" />
							</button>
						)}
					</label>

					<div className="inline-flex rounded-xl bg-white p-0.5 shadow-[inset_0_0_0_1px_#e2e6ec]">
						<button
							type="button"
							onClick={() => setView("list")}
							className={cn(
								"inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition",
								view === "list"
									? "bg-brand text-white"
									: "text-ink-2 hover:bg-paper-2",
							)}
						>
							<ListChecks className="size-3.5" />
							任务清单
						</button>
						<button
							type="button"
							onClick={() => setView("gantt")}
							className={cn(
								"inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition",
								view === "gantt"
									? "bg-brand text-white"
									: "text-ink-2 hover:bg-paper-2",
							)}
						>
							<GanttChart className="size-3.5" />
							甘特图
						</button>
					</div>
				</div>
			</div>

			{/* 内容区域 */}
			<main className="mt-4 flex-1 pb-12">
				{isLoading ? (
					<div className="rounded-2xl border border-[#e7ebf0] bg-white p-12 text-center text-xs text-muted">
						正在加载任务…
					</div>
				) : filteredTasks.length === 0 ? (
					<div className="rounded-2xl border border-[#e7ebf0] bg-white p-12 text-center">
						<p className="text-sm font-medium text-foreground">
							{tasks.length === 0
								? "当前还没有分配给您的任务"
								: "没有符合筛选条件的任务"}
						</p>
						{!closed && tasks.length === 0 && (
							<button
								type="button"
								onClick={() => setComposerOpen(true)}
								className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"
							>
								<Plus className="size-4" />
								给自己添加第一条任务
							</button>
						)}
					</div>
				) : view === "gantt" ? (
					<div className="rounded-2xl border border-[#e7ebf0] bg-white p-4 shadow-xs">
						<ProjectGanttChart
							tasks={filteredTasks}
							projectWarnDays={warnDays}
							projectUrgentDays={urgentDays}
							activeTaskId={activeTaskId}
							onSelectTask={(t) => setActiveTaskId(t.id)}
						/>
					</div>
				) : (
					<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white shadow-xs">
						<div className="divide-y divide-[#eef1f5]">
							{filteredTasks.map((t) => {
								const pct = getTaskProgressPct(t);
								const alert = computeTaskAlert(t, warnDays, urgentDays);
								const startISO = extractISODate(t.start_at);
								const dueISO = extractISODate(t.due_at);
								const days =
									startISO && dueISO ? calcDurationDays(startISO, dueISO) : null;
								const isSelf = t.created_by_role === "member";
								const statusKey = getTaskCompletionState(t);

								return (
									<button
										key={t.id}
										type="button"
										onClick={() => setActiveTaskId(t.id)}
										className="flex w-full flex-col gap-2.5 px-4 py-3.5 text-left transition hover:bg-paper md:flex-row md:items-center md:justify-between"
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
															: "bg-paper-2 text-muted",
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
											<div className="flex flex-wrap items-center gap-3 text-xs text-muted">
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

										<div className="flex shrink-0 items-center gap-3">
											<div className="w-28">
												<div className="mb-1 flex items-center justify-between text-[11px]">
													<span className="text-muted">完成度</span>
													<span className="num font-semibold text-foreground">
														{pct}%
													</span>
												</div>
												<div className="h-2 overflow-hidden rounded-full bg-paper-2">
													<div
														className={cn(
															"h-full rounded-full transition-all",
															pct >= 100
																? "bg-[#23855a]"
																: "bg-brand",
														)}
														style={{ width: `${pct}%` }}
													/>
												</div>
											</div>
											<span className="rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs font-semibold text-brand-deep">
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
