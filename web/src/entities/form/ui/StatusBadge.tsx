import type { FormStatus, IssueStatus, ProgressState } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";

type Tone = "ok" | "part" | "rej" | "pend";

const TONE_CLASS: Record<Tone, string> = {
	ok: "bg-st-ok-soft text-st-ok-fg",
	part: "bg-st-part-soft text-st-part-fg",
	rej: "bg-st-rej-soft text-st-rej-fg",
	pend: "bg-st-pend-soft text-st-pend-fg",
};

/** 柔和色块 + 圆点的状态胶囊，所有状态徽章共用 */
function Pill({ tone, children, className }: { tone: Tone; children: string; className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium whitespace-nowrap",
				TONE_CLASS[tone],
				className,
			)}
		>
			<span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
			{children}
		</span>
	);
}

const FORM_STATUS_META: Record<FormStatus, { label: string; tone: Tone }> = {
	draft: { label: "草稿", tone: "pend" },
	open: { label: "收集中", tone: "ok" },
	closed: { label: "已关闭", tone: "pend" },
};

const ISSUE_STATUS_META: Record<IssueStatus, { label: string; tone: Tone }> = {
	pending: { label: "待整改", tone: "pend" },
	partial: { label: "部分整改", tone: "part" },
	rectified: { label: "已整改", tone: "ok" },
	rejected: { label: "已驳回", tone: "rej" },
};

const PROGRESS_STATE_META: Record<ProgressState, { label: string; tone: Tone }> = {
	not_started: { label: "未提交", tone: "pend" },
	in_progress: { label: "进行中", tone: "part" },
	completed: { label: "已完成", tone: "ok" },
};

/** 表单生命周期状态徽章 */
export function FormStatusBadge({ status, className }: { status: FormStatus; className?: string }) {
	const meta = FORM_STATUS_META[status];
	return (
		<Pill tone={meta.tone} className={className}>
			{meta.label}
		</Pill>
	);
}

/** 整改记录状态徽章 */
export function IssueStatusBadge({
	status,
	label,
	className,
}: {
	status: IssueStatus;
	label?: string;
	className?: string;
}) {
	const meta = ISSUE_STATUS_META[status];
	return (
		<Pill tone={meta.tone} className={className}>
			{label ?? meta.label}
		</Pill>
	);
}

/** 责任人整改进度状态徽章（驳回优先，其次完成、进行中、未提交） */
export function AssigneeStatusDot({
	rejected,
	rectified,
	partial = 0,
	pending,
}: {
	rejected: number;
	rectified: number;
	partial?: number;
	pending: number;
	isSelfReport?: boolean;
}) {
	if (rejected > 0) return <Pill tone="rej">有驳回</Pill>;
	const total = pending + partial + rectified + rejected;
	if (total > 0 && rectified === total) return <Pill tone="ok">已完成</Pill>;
	if (rectified > 0 || partial > 0) return <Pill tone="part">进行中</Pill>;
	return <Pill tone="pend">未提交</Pill>;
}

/** 责任人进度状态徽章 */
export function ProgressStateBadge({ state }: { state: ProgressState }) {
	const meta = PROGRESS_STATE_META[state];
	return <Pill tone={meta.tone}>{meta.label}</Pill>;
}

/**
 * 整改状态图标：靠形状而不只靠颜色区分——
 * 已整改为实心对勾、部分整改为半填圆、驳回为实心叉、待整改为虚线圆。
 */
export function IssueStatusIcon({
	status,
	size = 15,
	className,
}: {
	status: IssueStatus;
	size?: number;
	className?: string;
}) {
	const label = ISSUE_STATUS_META[status].label;
	const common = {
		width: size,
		height: size,
		viewBox: "0 0 16 16",
		className: cn("shrink-0", className),
	};
	if (status === "rectified") {
		return (
			<svg {...common} role="img">
				<title>{label}</title>
				<circle cx="8" cy="8" r="7" fill="var(--st-ok)" />
				<path
					d="M4.8 8.3l2.1 2.1 4.2-4.4"
					fill="none"
					stroke="#fff"
					strokeWidth="1.7"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			</svg>
		);
	}
	if (status === "partial") {
		return (
			<svg {...common} role="img">
				<title>{label}</title>
				<circle
					cx="8"
					cy="8"
					r="6.3"
					fill="none"
					stroke="var(--st-part)"
					strokeWidth="1.6"
				/>
				<path d="M8 3.6a4.4 4.4 0 010 8.8z" fill="var(--st-part)" />
			</svg>
		);
	}
	if (status === "rejected") {
		return (
			<svg {...common} role="img">
				<title>{label}</title>
				<circle cx="8" cy="8" r="7" fill="var(--st-rej)" />
				<path
					d="M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6"
					stroke="#fff"
					strokeWidth="1.7"
					strokeLinecap="round"
				/>
			</svg>
		);
	}
	return (
		<svg {...common} role="img">
			<title>{label}</title>
			<circle
				cx="8"
				cy="8"
				r="6.3"
				fill="none"
				stroke="var(--st-pend)"
				strokeWidth="1.6"
				strokeDasharray="2.5 1.9"
			/>
		</svg>
	);
}
