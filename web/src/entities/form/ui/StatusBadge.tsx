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
	{ label: string; color: "warning" | "success" | "danger" }
> = {
	pending: { label: "待整改", color: "warning" },
	rectified: { label: "已整改", color: "success" },
	rejected: { label: "已退回", color: "danger" },
};

const PROGRESS_STATE_META: Record<
	ProgressState,
	{ label: string; color: "default" | "accent" | "success" }
> = {
	not_started: { label: "未开始", color: "default" },
	in_progress: { label: "进行中", color: "accent" },
	completed: { label: "已完成", color: "success" },
};

/** 表单生命周期状态徽章 */
export function FormStatusBadge({ status }: { status: FormStatus }) {
	const meta = FORM_STATUS_META[status];
	return (
		<Chip color={meta.color} variant="soft" size="sm">
			{meta.label}
		</Chip>
	);
}

/** 问题项整改状态徽章 */
export function IssueStatusBadge({ status }: { status: IssueStatus }) {
	const meta = ISSUE_STATUS_META[status];
	return (
		<Chip color={meta.color} variant="soft" size="sm">
			{meta.label}
		</Chip>
	);
}

/** 责任人整改进度状态徽章 */
export function ProgressStateBadge({ state }: { state: ProgressState }) {
	const meta = PROGRESS_STATE_META[state];
	return (
		<Chip color={meta.color} variant="soft" size="sm">
			{meta.label}
		</Chip>
	);
}
