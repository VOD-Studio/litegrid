import { z } from "zod";

/** 创建/编辑整改表单校验规则 */
export const formConfigSchema = z.object({
	title: z.string().trim().min(1, "表单标题不能为空").max(120, "标题最多 120 字"),
	description: z.string().max(2000, "说明最多 2000 字"),
	status: z.enum(["draft", "open", "closed"]),
	require_rectification_note: z.boolean(),
	passcode: z
		.string()
		.trim()
		.refine(
			(v) => v === "" || (v.length >= 4 && v.length <= 16),
			"口令留空表示免密，或填写 4–16 位",
		),
});

export type FormConfigValues = z.infer<typeof formConfigSchema>;

/** 批量粘贴责任人校验规则 */
export const batchAssigneeSchema = z.object({
	raw_text: z.string().trim().min(1, "请至少输入一位责任人姓名"),
});

export type BatchAssigneeValues = z.infer<typeof batchAssigneeSchema>;

/** 单个责任人校验规则 */
export const singleAssigneeSchema = z.object({
	name: z.string().trim().min(1, "姓名不能为空").max(64, "姓名最多 64 字"),
	label: z.string().trim().max(64, "标签最多 64 字"),
});

export type SingleAssigneeValues = z.infer<typeof singleAssigneeSchema>;

/** 退回重改原因校验规则 */
export const rejectIssueSchema = z.object({
	reason: z.string().trim().max(500, "退回原因最多 500 字"),
});

export type RejectIssueValues = z.infer<typeof rejectIssueSchema>;
