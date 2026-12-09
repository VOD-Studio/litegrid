import { getDueInfo } from "@entities/form/model/due";
import {
	type AssigneeProgressDTO,
	getIssueDisplayTitle,
	type IssueDTO,
} from "@entities/form/model/types";
import { DueBadge } from "@entities/form/ui/DueBadge";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { cn } from "@shared/lib/cn";
import { AppSelect } from "@shared/ui/AppSelect";
import { LoadingRegion, PageSkeleton, Skeleton } from "@shared/ui/Loading";
import { LogoMark } from "@shared/ui/Logo";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { ChevronDown, ChevronRight, ImageOff, Lock, Plus, Search, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useClaimPublicIssue,
	usePublicAssigneeIssues,
	usePublicAssigneesOverview,
	usePublicFormMeta,
	usePublicUnassignedIssues,
	useSubmitRectifications,
	useUnlockPublicForm,
} from "../api/public-api";
import { buildInitialDraft, draftReady, type IssueDraft, IssueDrawer } from "./IssueDrawer";
import { PublicAddIssueDialog } from "./PublicAddIssueDialog";

export interface PublicRectifyExperienceProps {
	token: string;
	/** 单人直达链接参数 ?a= */
	initialAssigneeId?: string;
}

/** 清单排序：驳回优先，其次待整改、部分整改 */
const STATUS_ORDER = { rejected: 0, pending: 1, partial: 2, rectified: 3 } as const;

const AVATAR_TONES = [
	"bg-brand-soft text-brand-deep",
	"bg-st-ok-soft text-st-ok-fg",
	"bg-mist text-ink-2",
	"bg-st-part-soft text-st-part-fg",
];

/**
 * 分享链接填报页：口令 → 选择自己（在本机记住）→ 我的整改清单。
 * 点开一条在底部抽屉里拍照、选整改程度并单独提交；也可认领待认领问题、上报新问题。
 */
export function PublicRectifyExperience({
	token,
	initialAssigneeId,
}: PublicRectifyExperienceProps) {
	const storageKey = `litegrid:assignee:${token}`;
	const [me, setMe] = useState<string | null>(() => {
		if (initialAssigneeId) return initialAssigneeId;
		try {
			return window.localStorage.getItem(storageKey);
		} catch {
			return null;
		}
	});

	const metaQuery = usePublicFormMeta(token);
	const meta = metaQuery.data;
	const unlocked = Boolean(meta?.unlocked);
	const assigneesQuery = usePublicAssigneesOverview(token, unlocked);
	const poolQuery = usePublicUnassignedIssues(token, unlocked);
	const issuesQuery = usePublicAssigneeIssues(token, me, unlocked && Boolean(me));

	const remember = (id: string | null) => {
		setMe(id);
		try {
			if (id) window.localStorage.setItem(storageKey, id);
			else window.localStorage.removeItem(storageKey);
		} catch {
			// 隐私模式下本地存储不可用时只在本次会话记住
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只响应直达参数变化
	useEffect(() => {
		if (initialAssigneeId) remember(initialAssigneeId);
	}, [initialAssigneeId]);

	// 记住的人已被移出名单时回到选人页
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在查询出错时处理
	useEffect(() => {
		if (issuesQuery.isError) remember(null);
	}, [issuesQuery.isError]);

	if (metaQuery.isLoading) {
		return (
			<Shell>
				<PageSkeleton variant="mobile" label="正在打开整改清单" />
			</Shell>
		);
	}
	if (!meta) {
		return (
			<Shell>
				<div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
					<LogoMark size={40} />
					<p className="mt-5 font-display text-xl">链接无效或已失效</p>
					<p className="mt-2 text-muted">请向管理员重新索取分享链接。</p>
				</div>
			</Shell>
		);
	}
	if (meta.requires_passcode && !unlocked) {
		return <PasscodeGate token={token} title={meta.title} description={meta.description} />;
	}

	const people = assigneesQuery.data?.items ?? [];
	const pool = poolQuery.data ?? [];
	const closed = meta.status === "closed";

	if (!me) {
		return (
			<IdentityPicker
				token={token}
				title={meta.title}
				people={people}
				pool={pool}
				closed={closed}
				maxPhotos={meta.max_photos_per_field || 6}
				onPick={(id) => remember(id)}
			/>
		);
	}

	return (
		<Checklist
			token={token}
			me={me}
			meta={{
				title: meta.title,
				description: meta.description,
				closed,
				requireNote: meta.require_rectification_note,
				maxPhotos: meta.max_photos_per_field || 6,
			}}
			people={people}
			pool={pool}
			issues={issuesQuery.data?.issues ?? []}
			loading={issuesQuery.isLoading}
			onSwitch={() => remember(null)}
		/>
	);
}

function Shell({ children }: { children: React.ReactNode }) {
	return (
		<div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-paper">
			{children}
		</div>
	);
}

/* ===================== 口令 ===================== */

function PasscodeGate({
	token,
	title,
	description,
}: {
	token: string;
	title: string;
	description: string;
}) {
	const unlock = useUnlockPublicForm(token);
	const [code, setCode] = useState("");
	const [shake, setShake] = useState(0);

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		if (!code.trim()) return;
		try {
			await unlock.mutateAsync(code.trim());
		} catch (err) {
			setShake((n) => n + 1);
			setCode("");
			toast.error(err instanceof Error ? err.message : "口令不对，再试一次");
		}
	};

	return (
		<Shell>
			<div className="flex flex-1 flex-col px-6 pt-7 pb-8">
				<LogoMark size={34} />
				<div className="mt-7 text-[13px] text-muted">整改清单</div>
				<h1 className="mt-1.5 font-display text-[26px] leading-[1.35] font-semibold">
					{title}
				</h1>
				{description && (
					<p className="mt-3 leading-relaxed whitespace-pre-wrap text-ink-2">
						{description}
					</p>
				)}
				<form onSubmit={(e) => void submit(e)} className="mt-9">
					<label htmlFor="passcode" className="flex items-center gap-2 font-medium">
						<Lock className="size-4 text-muted" />
						输入访问口令
					</label>
					<input
						key={shake}
						id="passcode"
						value={code}
						onChange={(e) => setCode(e.target.value)}
						inputMode="numeric"
						autoComplete="one-time-code"
						aria-label="访问口令"
						placeholder="管理员给你的口令"
						className={cn(
							"num mt-3 h-[60px] w-full rounded-2xl bg-white px-5 text-center text-[26px] tracking-[0.3em] shadow-[var(--shadow-soft)] outline-none placeholder:text-base placeholder:tracking-normal placeholder:text-[#8a93a3] focus:shadow-[inset_0_0_0_1.5px_var(--focus)]",
							shake > 0 && "lg-shake",
						)}
					/>
					<button
						type="submit"
						disabled={!code.trim() || unlock.isPending}
						className="mt-4 h-[54px] w-full rounded-2xl bg-brand text-base font-semibold text-white transition active:scale-[0.98] disabled:bg-mist-2 disabled:text-[#8792a2]"
					>
						{unlock.isPending ? "正在验证…" : "进入"}
					</button>
				</form>
				<p className="mt-auto pt-10 text-center text-[13px] text-muted">
					不知道口令？请问发链接给你的管理员
				</p>
			</div>
		</Shell>
	);
}

/* ===================== 选择身份 ===================== */

function IdentityPicker({
	token,
	title,
	people,
	pool,
	closed,
	maxPhotos,
	onPick,
}: {
	token: string;
	title: string;
	people: AssigneeProgressDTO[];
	pool: IssueDTO[];
	closed: boolean;
	maxPhotos: number;
	onPick: (id: string) => void;
}) {
	const [q, setQ] = useState("");
	const [poolOpen, setPoolOpen] = useState(false);
	const [addOpen, setAddOpen] = useState(false);
	const list = people.filter(
		(p) => !q.trim() || `${p.assignee.name}${p.assignee.label}`.includes(q.trim()),
	);

	return (
		<Shell>
			<div className="flex flex-1 flex-col px-5 pt-6 pb-28">
				<div className="flex items-center gap-2 text-[14px] text-muted">
					<LogoMark size={26} />
					<span className="truncate">{title}</span>
				</div>
				<h1 className="mt-6 font-display text-[26px] font-semibold">你是哪一位？</h1>
				<p className="mt-1.5 text-[14px] text-muted">
					选中自己就能看到名下的问题；这台手机下次会直接认出你。
				</p>
				<label className="relative mt-5 block">
					<Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted" />
					<input
						value={q}
						onChange={(e) => setQ(e.target.value)}
						placeholder="搜索姓名或部门"
						aria-label="搜索姓名"
						className="h-[50px] w-full rounded-[14px] bg-white pr-4 pl-11 text-base shadow-[var(--shadow-soft)] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<div className="mt-3 flex flex-col gap-2">
					{list.map((p, i) => {
						const pr = p.progress;
						return (
							<button
								key={p.assignee.id}
								type="button"
								onClick={() => onPick(p.assignee.id)}
								className="lg-rise flex min-h-[64px] items-center gap-3 rounded-2xl bg-white pr-4 pl-3 text-left shadow-[var(--shadow-soft)] transition active:scale-[0.98]"
								style={{ "--i": Math.min(i, 10) } as React.CSSProperties}
							>
								<span
									className={cn(
										"flex size-10 shrink-0 items-center justify-center rounded-full font-display font-semibold",
										AVATAR_TONES[i % AVATAR_TONES.length],
									)}
								>
									{p.assignee.name.slice(0, 1)}
								</span>
								<span className="min-w-0 flex-1 leading-snug">
									<span className="block truncate font-medium">
										{p.assignee.name}
									</span>
									<span className="block truncate text-[13px] text-muted">
										{p.assignee.label}
									</span>
								</span>
								<span className="flex flex-col items-end gap-1.5">
									<span className="num text-[13px] text-muted">
										已整改 {pr.rectified}/{pr.total}
									</span>
									<span className="flex items-center gap-2 text-[12px]">
										{pr.rejected > 0 && (
											<span className="text-st-rej-fg">
												驳回 {pr.rejected}
											</span>
										)}
										<span className="h-1.5 w-11 overflow-hidden rounded-full bg-mist">
											<span
												className="block h-full rounded-full bg-brand"
												style={{
													width: `${pr.total ? (pr.rectified / pr.total) * 100 : 0}%`,
												}}
											/>
										</span>
									</span>
								</span>
							</button>
						);
					})}
					{list.length === 0 && (
						<p className="py-8 text-center leading-relaxed text-muted">
							名单里没有「{q}」
							<br />
							请联系管理员把你加进来
						</p>
					)}
					{pool.length > 0 && (
						<button
							type="button"
							onClick={() => setPoolOpen(true)}
							className="mt-1 flex min-h-[64px] items-center gap-3 rounded-2xl pr-4 pl-3 text-left shadow-[inset_0_0_0_1.5px_var(--color-mist-2)]"
						>
							<span className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted shadow-[inset_0_0_0_1.5px_#b8c0cc]">
								?
							</span>
							<span className="flex-1 leading-snug">
								<span className="block font-medium">还没人认领的问题</span>
								<span className="text-[13px] text-muted">
									{pool.length} 个问题等人认领
								</span>
							</span>
							<ChevronRight className="size-4 text-[#8a93a3]" />
						</button>
					)}
				</div>
			</div>
			{!closed && <AddFab onClick={() => setAddOpen(true)} />}
			<PoolSheet
				token={token}
				open={poolOpen}
				onClose={() => setPoolOpen(false)}
				pool={pool}
				people={people}
				me={null}
				closed={closed}
				onClaimed={(id) => onPick(id)}
			/>
			<PublicAddIssueDialog
				open={addOpen}
				onClose={() => setAddOpen(false)}
				token={token}
				assignees={people}
				defaultAssigneeId={null}
				maxPhotos={maxPhotos}
			/>
		</Shell>
	);
}

function AddFab({ onClick }: { onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="fixed bottom-[max(26px,env(safe-area-inset-bottom))] left-1/2 z-20 flex h-[50px] -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-[22px] font-medium text-paper shadow-[var(--shadow-soft)] transition active:scale-95"
		>
			<Plus className="size-[18px]" />
			上报新问题
		</button>
	);
}

/* ===================== 待认领 ===================== */

function PoolSheet({
	token,
	open,
	onClose,
	pool,
	people,
	me,
	closed,
	onClaimed,
}: {
	token: string;
	open: boolean;
	onClose: () => void;
	pool: IssueDTO[];
	people: AssigneeProgressDTO[];
	me: string | null;
	closed: boolean;
	onClaimed: (assigneeId: string) => void;
}) {
	const [claimant, setClaimant] = useState(me ?? "");
	return (
		<Sheet open={open} onClose={onClose} ariaLabel="待认领的问题" side="bottom">
			<div className="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
				<div className="flex-1">
					<h2 className="font-display text-xl font-semibold">还没人认领的问题</h2>
					<p className="mt-1 text-[13.5px] text-muted">
						认领后会转到你名下，再拍照整改。
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-9 items-center justify-center rounded-full bg-mist text-ink-2"
				>
					<X className="size-4" />
				</button>
			</div>
			{!me && (
				<div className="shrink-0 px-5 pb-3">
					<AppSelect
						ariaLabel="认领到谁名下"
						placeholder="先选你是哪一位"
						options={people.map((p) => ({
							value: p.assignee.id,
							label: p.assignee.label
								? `${p.assignee.name} · ${p.assignee.label}`
								: p.assignee.name,
						}))}
						value={claimant}
						onChange={setClaimant}
						fullWidth
					/>
				</div>
			)}
			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-4 pt-0 pb-8"
				aria-label="待认领问题列表"
			>
				<PoolList
					token={token}
					pool={pool}
					claimant={me ?? claimant}
					closed={closed}
					onClaimed={onClaimed}
				/>
			</ScrollArea>
		</Sheet>
	);
}

function PoolList({
	token,
	pool,
	claimant,
	closed,
	onClaimed,
}: {
	token: string;
	pool: IssueDTO[];
	claimant: string;
	closed: boolean;
	onClaimed: (assigneeId: string) => void;
}) {
	const claim = useClaimPublicIssue(token);
	const doClaim = async (iss: IssueDTO) => {
		if (!claimant) {
			toast("先选择你是哪一位");
			return;
		}
		try {
			await claim.mutateAsync({ issueId: iss.id, assignee_id: claimant });
			toast.success("认领成功，已加到你的清单");
			onClaimed(claimant);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "认领失败，可能已被别人认领");
		}
	};
	return (
		<div className="flex flex-col gap-2.5">
			{pool.map((iss) => (
				<div
					key={iss.id}
					className="flex items-center gap-3 rounded-[18px] bg-white p-2.5 pr-3.5 shadow-[var(--shadow-soft)]"
				>
					<Thumb issue={iss} size={52} />
					<span className="min-w-0 flex-1 leading-snug font-medium">
						{getIssueDisplayTitle(iss)}
					</span>
					{!closed && (
						<button
							type="button"
							onClick={() => void doClaim(iss)}
							disabled={claim.isPending}
							className="h-[38px] shrink-0 rounded-xl bg-brand-soft px-4 text-[14px] font-semibold text-brand-deep transition active:scale-95 disabled:opacity-50"
						>
							认领到我名下
						</button>
					)}
				</div>
			))}
		</div>
	);
}

function Thumb({ issue, size = 64 }: { issue: IssueDTO; size?: number }) {
	const photo = issue.original_photos[0] ?? issue.rectification?.photos[0];
	const count = issue.original_photos.length;
	return (
		<span
			className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[13px] bg-mist text-[#8a93a3]"
			style={{ width: size, height: size }}
		>
			{photo ? (
				<img
					src={photo.thumb_url}
					alt=""
					className="size-full object-cover"
					loading="lazy"
				/>
			) : (
				<ImageOff className="size-5" />
			)}
			{count > 1 && (
				<span className="num absolute right-1 bottom-1 flex h-[18px] items-center rounded-full bg-[rgba(15,27,45,0.62)] px-1.5 text-[11px] text-white">
					{count}
				</span>
			)}
		</span>
	);
}

/* ===================== 我的清单 ===================== */

function Checklist({
	token,
	me,
	meta,
	people,
	pool,
	issues,
	loading,
	onSwitch,
}: {
	token: string;
	me: string;
	meta: {
		title: string;
		description: string;
		closed: boolean;
		requireNote: boolean;
		maxPhotos: number;
	};
	people: AssigneeProgressDTO[];
	pool: IssueDTO[];
	issues: IssueDTO[];
	loading: boolean;
	onSwitch: () => void;
}) {
	const submit = useSubmitRectifications(token, me);
	const [drafts, setDrafts] = useState<Record<string, IssueDraft>>({});
	const [openId, setOpenId] = useState<string | null>(null);
	const [showDone, setShowDone] = useState(false);
	const [addOpen, setAddOpen] = useState(false);
	const [lightbox, setLightbox] = useState<{
		photos: Array<{ thumbUrl: string; fullUrl: string }>;
		index: number;
	} | null>(null);

	// 用服务端数据刷新未改动的草稿，保留正在编辑的
	useEffect(() => {
		setDrafts((prev) => {
			const next: Record<string, IssueDraft> = {};
			for (const iss of issues) {
				next[iss.id] = prev[iss.id]?.dirty ? prev[iss.id] : buildInitialDraft(iss);
			}
			return next;
		});
	}, [issues]);

	const whoami = people.find((p) => p.assignee.id === me)?.assignee;
	const todo = useMemo(
		() =>
			issues
				.filter((i) => i.status !== "rectified")
				.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]),
		[issues],
	);
	const done = issues.filter((i) => i.status === "rectified");
	const rejected = issues.filter((i) => i.status === "rejected").length;
	const ratio = issues.length ? done.length / issues.length : 0;
	const current = issues.find((i) => i.id === openId) ?? null;

	let statusText = `还剩 ${todo.length} 项`;
	let statusClass = "text-muted";
	if (meta.closed) {
		statusText = "表单已停止收集，只能查看";
	} else if (issues.length && !todo.length) {
		statusText = "全部完成，辛苦了";
		statusClass = "text-st-ok-fg";
	} else if (rejected) {
		statusText = `${rejected} 项被驳回，先处理它`;
		statusClass = "text-st-rej-fg";
	}

	const submitCurrent = async () => {
		if (!current) return;
		const d = drafts[current.id];
		if (!d || !draftReady(d, meta.requireNote)) return;
		try {
			await submit.mutateAsync([
				{
					issue_id: current.id,
					status: d.status,
					note: d.note.trim(),
					photo_ids: d.photos.filter((p) => p.mediaId).map((p) => p.mediaId as string),
				},
			]);
			setDrafts((prev) => ({ ...prev, [current.id]: { ...d, dirty: false } }));
			setOpenId(null);
			toast.success(
				d.status === "partial" ? "进度已提交，做完记得再来" : "已提交，管理员会尽快查看",
			);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交失败，请重试");
		}
	};

	return (
		<Shell>
			<header className="px-5 pt-[18px] pb-1.5">
				<div className="flex items-center justify-between">
					<LogoMark size={28} />
					<button
						type="button"
						onClick={onSwitch}
						aria-label="切换身份"
						className="inline-flex h-[38px] items-center gap-2 rounded-full bg-white pr-3 pl-1 text-[14px] font-medium shadow-[var(--shadow-soft)]"
					>
						<span className="flex size-[30px] items-center justify-center rounded-full bg-brand-soft font-display text-[13px] font-semibold text-brand-deep">
							{whoami?.name.slice(0, 1) ?? "?"}
						</span>
						{whoami?.name ?? "我"}
						{whoami?.label && (
							<span className="font-normal text-muted">{whoami.label}</span>
						)}
						<ChevronDown className="size-3.5 text-muted" />
					</button>
				</div>
				<div className="mt-5 flex items-center gap-4">
					<div className="min-w-0 flex-1">
						<div className="text-[13px] text-muted">整改清单</div>
						<h1 className="mt-1 font-display text-[23px] leading-[1.35] font-semibold">
							{meta.title}
						</h1>
						<p className={cn("mt-2 text-[13.5px] font-medium", statusClass)}>
							{statusText}
						</p>
					</div>
					<ProgressRing
						value={ratio}
						size={78}
						stroke={7}
						label={`已完成 ${done.length} / ${issues.length}`}
					>
						<span className="num">
							<b className="text-xl font-semibold">{done.length}</b>
							<span className="text-[13px] text-muted">/{issues.length}</span>
						</span>
					</ProgressRing>
				</div>
				{meta.description && (
					<p className="mt-3 rounded-[14px] bg-paper-2 px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
						{meta.description}
					</p>
				)}
			</header>

			<main className="flex-1 pb-28">
				{loading && (
					<LoadingRegion
						label="正在加载你的清单"
						className="flex flex-col gap-2.5 px-4 pt-4"
					>
						{[0, 1, 2].map((i) => (
							<div
								key={i}
								className="flex items-center gap-3 rounded-[18px] bg-white p-3"
							>
								<Skeleton className="size-16 rounded-[14px]" />
								<div className="flex flex-1 flex-col gap-2">
									<Skeleton className="h-4 w-4/5 rounded" />
									<Skeleton className="h-3 w-1/2 rounded" />
								</div>
							</div>
						))}
					</LoadingRegion>
				)}

				{todo.length > 0 && (
					<>
						<SectionTitle
							label={meta.closed ? "未完成" : "等你整改"}
							count={todo.length}
						/>
						{todo.map((iss, i) => (
							<button
								key={iss.id}
								type="button"
								onClick={() => setOpenId(iss.id)}
								className="lg-rise mx-4 mb-2.5 flex w-[calc(100%-32px)] items-center gap-3.5 rounded-[18px] bg-white p-2.5 pr-3.5 text-left shadow-[var(--shadow-soft)] transition active:scale-[0.98]"
								style={{ "--i": Math.min(i, 10) } as React.CSSProperties}
							>
								<Thumb issue={iss} />
								<span className="min-w-0 flex-1">
									<span className="block leading-snug font-medium">
										{getIssueDisplayTitle(iss)}
									</span>
									<span className="mt-2 flex items-center gap-2">
										<IssueStatusBadge
											status={iss.status}
											label={
												iss.status === "rejected"
													? "被驳回，需重拍"
													: undefined
											}
										/>
										<DueBadge info={getDueInfo(iss.due_at, iss.status)} />
										{drafts[iss.id]?.dirty && (
											<span className="text-[12.5px] text-brand">
												有未提交的修改
											</span>
										)}
									</span>
								</span>
								<ChevronRight className="size-[18px] shrink-0 text-[#8a93a3]" />
							</button>
						))}
					</>
				)}

				{!loading && issues.length > 0 && todo.length === 0 && (
					<div className="lg-rise mx-4 mt-6 rounded-[22px] bg-white px-6 py-8 text-center shadow-[var(--shadow-soft)]">
						<p className="font-display text-[19px] font-semibold">
							名下的问题都整改完了
						</p>
						<p className="mt-1.5 text-[14px] leading-relaxed text-muted">
							被驳回的问题会自动回到这里
						</p>
					</div>
				)}
				{!loading && issues.length === 0 && (
					<div className="mx-4 mt-6 rounded-[22px] bg-white px-6 py-8 text-center shadow-[var(--shadow-soft)]">
						<p className="font-display text-[19px] font-semibold">你名下还没有问题</p>
						<p className="mt-1.5 text-[14px] leading-relaxed text-muted">
							可以认领下面的问题，或上报你发现的问题。
						</p>
					</div>
				)}

				{pool.length > 0 && (
					<>
						<SectionTitle label="还没人认领" count={pool.length} />
						<div className="px-4">
							<PoolList
								token={token}
								pool={pool}
								claimant={me}
								closed={meta.closed}
								onClaimed={() => {}}
							/>
						</div>
					</>
				)}

				{done.length > 0 && (
					<>
						<button
							type="button"
							onClick={() => setShowDone((v) => !v)}
							aria-expanded={showDone}
							className="flex w-full items-center gap-2 px-[22px] pt-6 pb-2.5 text-[13.5px] text-muted"
						>
							已完成{" "}
							<b className="num font-semibold text-foreground">{done.length}</b>
							<span className="ml-auto font-medium text-brand">
								{showDone ? "收起" : "展开"}
							</span>
						</button>
						<div className="lg-collapse" data-open={showDone}>
							<div>
								{done.map((iss) => (
									<button
										key={iss.id}
										type="button"
										onClick={() => setOpenId(iss.id)}
										className="mx-4 mb-2 flex w-[calc(100%-32px)] items-center gap-3 rounded-[18px] bg-white/60 p-2 pr-3.5 text-left"
									>
										<Thumb issue={iss} size={44} />
										<span className="min-w-0 flex-1 text-[14.5px] text-ink-2">
											{getIssueDisplayTitle(iss)}
										</span>
										<IssueStatusBadge status="rectified" />
									</button>
								))}
							</div>
						</div>
					</>
				)}
			</main>

			{!meta.closed && <AddFab onClick={() => setAddOpen(true)} />}

			<IssueDrawer
				open={Boolean(current)}
				issue={current}
				draft={current ? (drafts[current.id] ?? buildInitialDraft(current)) : null}
				onClose={() => setOpenId(null)}
				onChange={(d) => current && setDrafts((prev) => ({ ...prev, [current.id]: d }))}
				onSubmit={() => void submitCurrent()}
				submitting={submit.isPending}
				readOnly={meta.closed}
				uploadUrl={`/api/v1/public/forms/${token}/media`}
				maxPhotos={meta.maxPhotos}
				requireNote={meta.requireNote}
				onOpenPhotos={(photos, index) => setLightbox({ photos, index })}
			/>
			<PublicAddIssueDialog
				open={addOpen}
				onClose={() => setAddOpen(false)}
				token={token}
				assignees={people}
				defaultAssigneeId={me}
				maxPhotos={meta.maxPhotos}
			/>
			<PhotoLightbox
				title={current ? getIssueDisplayTitle(current) : undefined}
				groups={[{ label: "问题原图", photos: lightbox?.photos ?? [] }]}
				target={lightbox ? { group: 0, index: lightbox.index } : null}
				onTargetChange={(t) =>
					setLightbox((lb) => (lb && t ? { ...lb, index: t.index } : null))
				}
			/>
		</Shell>
	);
}

function SectionTitle({ label, count }: { label: string; count: number }) {
	return (
		<div className="flex items-center gap-2 px-[22px] pt-6 pb-2.5 text-[13.5px] text-muted">
			{label}
			<b className="num font-semibold text-foreground">{count}</b>
		</div>
	);
}
