import type { FormStatus, IssueStatus, ProgressState } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";

const FORM_STATUS_META: Record<FormStatus, { label: string; dotClass: string; textClass: string }> =
	{
		draft: { label: "草稿", dotClass: "bg-zinc-400", textClass: "text-zinc-600" },
		open: { label: "收集中", dotClass: "bg-emerald-500", textClass: "text-emerald-700" },
		closed: { label: "已关闭", dotClass: "bg-zinc-400", textClass: "text-zinc-500" },
	};

const ISSUE_STATUS_META: Record<
	IssueStatus,
	{ label: string; dotClass: string; badgeClass: string }
> = {
	pending: {
		label: "待整改",
		dotClass: "bg-amber-500",
		badgeClass: "bg-amber-50 text-amber-700 ring-amber-200/80",
	},
	rectified: {
		label: "已提交",
		dotClass: "bg-emerald-500",
		badgeClass: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
	},
	rejected: {
		label: "已驳回",
		dotClass: "bg-rose-500",
		badgeClass: "bg-rose-50 text-rose-700 ring-rose-200/80",
	},
};

const PROGRESS_STATE_META: Record<
	ProgressState,
	{ label: string; dotClass: string; textClass: string }
> = {
	not_started: { label: "未提交", dotClass: "bg-zinc-300", textClass: "text-zinc-500" },
	in_progress: { label: "进行中", dotClass: "bg-sky-500", textClass: "text-sky-700" },
	completed: { label: "已提交", dotClass: "bg-emerald-500", textClass: "text-emerald-700" },
};

/** 表单生命周期状态（圆点 + 语义文字，贴合设计稿工具方言） */
export function FormStatusBadge({ status, className }: { status: FormStatus; className?: string }) {
	const meta = FORM_STATUS_META[status];
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium",
				meta.textClass,
				className,
			)}
		>
			<span className={cn("size-1.5 shrink-0 rounded-full", meta.dotClass)} />
			{meta.label}
		</span>
	);
}

/** 整改记录状态徽章 */
export function IssueStatusBadge({
	status,
	label,
	className,
}: {
	status: IssueStatus;
	/** 可选自定义文案（如移动端「被驳回」） */
	label?: string;
	className?: string;
}) {
	const meta = ISSUE_STATUS_META[status];
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
				meta.badgeClass,
				className,
			)}
		>
			<span className={cn("size-1.5 shrink-0 rounded-full", meta.dotClass)} />
			{label ?? meta.label}
		</span>
	);
}

/** 责任人整改进度状态（含「有驳回 / 已提交 / 未提交」派生语义） */
export function AssigneeStatusDot({
	rejected,
	rectified,
	pending,
	isSelfReport = true,
}: {
	rejected: number;
	rectified: number;
	pending: number;
	isSelfReport?: boolean;
}) {
	if (rejected > 0) {
		return (
			<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-rose-600">
				<span className="size-1.5 rounded-full bg-rose-500" />
				有驳回
			</span>
		);
	}
	if (isSelfReport) {
		if (rectified > 0) {
			return (
				<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700">
					<span className="size-1.5 rounded-full bg-emerald-500" />
					已提交
				</span>
			);
		}
		return (
			<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-400">
				<span className="size-1.5 rounded-full bg-zinc-300" />
				未提交
			</span>
		);
	}
	const total = pending + rectified + rejected;
	if (total > 0 && rectified === total) {
		return (
			<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700">
				<span className="size-1.5 rounded-full bg-emerald-500" />
				已完成
			</span>
		);
	}
	if (rectified > 0) {
		return (
			<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-sky-700">
				<span className="size-1.5 rounded-full bg-sky-500" />
				进行中
			</span>
		);
	}
	return (
		<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-400">
			<span className="size-1.5 rounded-full bg-zinc-300" />
			未提交
		</span>
	);
}

/** 责任人进度状态（保留向后兼容） */
export function ProgressStateBadge({ state }: { state: ProgressState }) {
	const meta = PROGRESS_STATE_META[state];
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium",
				meta.textClass,
			)}
		>
			<span className={cn("size-1.5 shrink-0 rounded-full", meta.dotClass)} />
			{meta.label}
		</span>
	);
}
