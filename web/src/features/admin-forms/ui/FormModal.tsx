import type { FormDTO, FormStatus } from "@entities/form/model/types";
import { Button, Input, TextArea } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { useForm } from "@tanstack/react-form";
import { toast } from "sonner";
import { useCreateForm, useUpdateForm } from "../api/forms-api";
import { formConfigSchema } from "../model/schema";

export interface FormModalProps {
	open: boolean;
	onClose: () => void;
	/** 传入则为编辑模式，否则为新建模式 */
	editing?: FormDTO | null;
	onCreated?: (form: FormDTO) => void;
}

/** 创建或编辑整改表单弹窗，采用 TanStack Form + Zod v4 校验与 HeroUI 控件。 */
export function FormModal({ open, onClose, editing, onCreated }: FormModalProps) {
	const isEdit = Boolean(editing);
	const createMutation = useCreateForm();
	const updateMutation = useUpdateForm(editing?.id ?? "");

	const form = useForm({
		defaultValues: {
			title: editing?.title ?? "",
			description: editing?.description ?? "",
			status: (editing?.status ?? "open") as FormStatus,
			require_rectification_note: editing?.require_rectification_note ?? false,
			passcode: "",
		},
		validators: {
			onSubmit: formConfigSchema,
		},
		onSubmit: async ({ value }) => {
			try {
				if (isEdit && editing) {
					const payload: {
						title: string;
						description: string;
						status: FormStatus;
						require_rectification_note: boolean;
						passcode?: string;
					} = {
						title: value.title,
						description: value.description,
						status: value.status,
						require_rectification_note: value.require_rectification_note,
					};
					if (value.passcode.trim() !== "") {
						payload.passcode = value.passcode.trim();
					}
					await updateMutation.mutateAsync(payload);
					toast.success("表单配置已保存");
					onClose();
				} else {
					const created = await createMutation.mutateAsync({
						title: value.title,
						description: value.description,
						status: value.status,
						require_rectification_note: value.require_rectification_note,
						passcode: value.passcode.trim(),
					});
					toast.success("整改表单已创建");
					onClose();
					onCreated?.(created);
				}
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "保存表单失败");
			}
		},
	});

	const pending = createMutation.isPending || updateMutation.isPending;

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title={isEdit ? "编辑表单配置" : "新建整改表单"}
			description={
				isEdit
					? "随时调整标题、说明、收集状态或访问口令"
					: "配置完成后自动生成可分享的移动端填报链接"
			}
			footer={
				<>
					<Button variant="outline" onPress={onClose} isDisabled={pending}>
						取消
					</Button>
					<Button
						type="submit"
						form="litegrid-form-config"
						variant="primary"
						isDisabled={pending}
					>
						{pending ? "保存中..." : isEdit ? "保存修改" : "创建表单"}
					</Button>
				</>
			}
		>
			<form
				id="litegrid-form-config"
				className="space-y-4"
				onSubmit={(e) => {
					e.preventDefault();
					e.stopPropagation();
					void form.handleSubmit();
				}}
			>
				<form.Field name="title">
					{(field) => (
						<div className="space-y-1.5">
							<label
								htmlFor="form-title"
								className="block text-sm font-medium text-zinc-800"
							>
								表单标题 <span className="text-red-500">*</span>
							</label>
							<Input
								id="form-title"
								fullWidth
								placeholder="例如：3月车间安全隐患整改收集"
								value={field.state.value}
								onChange={(e) => field.handleChange(e.target.value)}
								onBlur={field.handleBlur}
							/>
							{field.state.meta.errors[0] && (
								<p className="text-xs text-red-600">
									{typeof field.state.meta.errors[0] === "string"
										? field.state.meta.errors[0]
										: field.state.meta.errors[0]?.message}
								</p>
							)}
						</div>
					)}
				</form.Field>

				<form.Field name="description">
					{(field) => (
						<div className="space-y-1.5">
							<label
								htmlFor="form-desc"
								className="block text-sm font-medium text-zinc-800"
							>
								填报说明（可选）
							</label>
							<TextArea
								id="form-desc"
								fullWidth
								rows={3}
								placeholder="展示在手机填报页顶部，可写整改要求与截止时间"
								value={field.state.value}
								onChange={(e) => field.handleChange(e.target.value)}
								onBlur={field.handleBlur}
							/>
						</div>
					)}
				</form.Field>

				<form.Field name="status">
					{(field) => (
						<div className="space-y-1.5">
							<label
								htmlFor="form-status"
								className="block text-sm font-medium text-zinc-800"
							>
								收集状态
							</label>
							<select
								id="form-status"
								value={field.state.value}
								onChange={(e) => field.handleChange(e.target.value as FormStatus)}
								className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-blue-500"
							>
								<option value="open">收集中（责任人打开链接即可填报）</option>
								<option value="draft">草稿（暂不对外开放，配好再发布）</option>
								<option value="closed">已关闭（只读查看，禁止新提交）</option>
							</select>
						</div>
					)}
				</form.Field>

				<form.Field name="passcode">
					{(field) => (
						<div className="space-y-1.5">
							<label
								htmlFor="form-passcode"
								className="block text-sm font-medium text-zinc-800"
							>
								访问口令（可选，4–16 位）
							</label>
							<Input
								id="form-passcode"
								fullWidth
								placeholder={
									editing?.has_passcode
										? "已设置口令；留空保持不变，输入新值可覆盖"
										: "留空表示免口令直进"
								}
								value={field.state.value}
								onChange={(e) => field.handleChange(e.target.value)}
								onBlur={field.handleBlur}
							/>
							{field.state.meta.errors[0] && (
								<p className="text-xs text-red-600">
									{typeof field.state.meta.errors[0] === "string"
										? field.state.meta.errors[0]
										: field.state.meta.errors[0]?.message}
								</p>
							)}
						</div>
					)}
				</form.Field>

				<form.Field name="require_rectification_note">
					{(field) => (
						<label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-3">
							<div>
								<p className="text-sm font-medium text-zinc-900">
									要求必填整改文字说明
								</p>
								<p className="text-xs text-zinc-500">
									开启后责任人除上传照片外还须填写整改文字
								</p>
							</div>
							<input
								type="checkbox"
								checked={field.state.value}
								onChange={(e) => field.handleChange(e.target.checked)}
								className="size-4 accent-zinc-900"
							/>
						</label>
					)}
				</form.Field>
			</form>
		</DialogShell>
	);
}
