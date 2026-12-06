import type { FormStatus, IssueStatus, ProgressState } from "@entities/form/model/types";
import { Chip } from "@heroui/react";

const FORM_STATUS_META: Record<
	FormStatus,
	{ label: string; color: "default" | "success" | "warning" }
> = {
	draft: { label: "草稿", color: "default" },
	open: { label: "收集中", color: "success" },
	closed: { label: "已关闭", color: "warning" },
};

const ISSUE_STATUS_META: Record<
	IssueStatus,
	{ label: string; color: "warning" | "accent" | "success" | "danger" }
> = {
	pending: { label: "待整改", color: "warning" },
	partial: { label: "部分整改", color: "accent" },
	rectified: { label: "完全整改", color: "success" },
	rejected: { label: "已驳回", color: "danger" },
};

const PROGRESS_STATE_META: Record<
	ProgressState,
	{ label: string; color: "default" | "accent" | "success" }
> = {
	not_started: { label: "未提交", color: "default" },
	in_progress: { label: "进行中", color: "accent" },
	completed: { label: "已完成", color: "success" },
};

/** 表单生命周期状态徽章（HeroUI Chip） */
export function FormStatusBadge({ status, className }: { status: FormStatus; className?: string }) {
	const meta = FORM_STATUS_META[status];
	return (
		<Chip color={meta.color} variant="soft" size="sm" className={className}>
			{meta.label}
		</Chip>
	);
}

/** 整改记录状态徽章（HeroUI Chip） */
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
		<Chip color={meta.color} variant="soft" size="sm" className={className}>
			{label ?? meta.label}
		</Chip>
	);
}

/** 责任人整改进度状态徽章（HeroUI Chip） */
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
	if (rejected > 0) {
		return (
			<Chip color="danger" variant="soft" size="sm">
				有驳回
			</Chip>
		);
	}
	const total = pending + partial + rectified + rejected;
	if (total > 0 && rectified === total) {
		return (
			<Chip color="success" variant="soft" size="sm">
				已完成
			</Chip>
		);
	}
	if (rectified > 0 || partial > 0) {
		return (
			<Chip color="accent" variant="soft" size="sm">
				进行中
			</Chip>
		);
	}
	return (
		<Chip color="default" variant="soft" size="sm">
			未提交
		</Chip>
	);
}

/** 责任人进度状态（HeroUI Chip） */
export function ProgressStateBadge({ state }: { state: ProgressState }) {
	const meta = PROGRESS_STATE_META[state];
	return (
		<Chip color={meta.color} variant="soft" size="sm">
			{meta.label}
		</Chip>
	);
}
