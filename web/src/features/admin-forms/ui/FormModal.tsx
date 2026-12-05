import type { FormDTO, FormStatus } from "@entities/form/model/types";
import { Button, FieldError, Input, Label, Switch, TextArea, TextField } from "@heroui/react";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { useForm } from "@tanstack/react-form";
import { toast } from "sonner";
import { useCreateForm, useUpdateForm } from "../api/forms-api";
import { formConfigSchema } from "../model/schema";

const FORM_STATUS_OPTIONS = [
	{ value: "open", label: "收集中", description: "责任人打开分享链接即可提交整改" },
	{ value: "draft", label: "草稿", description: "暂不对外开放，配置完成后再发布" },
	{ value: "closed", label: "已关闭", description: "停止收集，责任人仅可只读查看" },
];

export interface FormModalProps {
	open: boolean;
	onClose: () => void;
	/** 传入则为编辑模式，否则为新建模式 */
	editing?: FormDTO | null;
	onCreated?: (form: FormDTO) => void;
}

/** 创建或编辑整改表单弹窗（HeroUI v3 Modal + TextField + Select + Switch + TanStack Form + Zod v4）。 */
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
					: "创建一个表单后，所有责任人通过同一条分享链接提交各自整改照片"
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
					{(field) => {
						const errMsg =
							typeof field.state.meta.errors[0] === "string"
								? field.state.meta.errors[0]
								: field.state.meta.errors[0]?.message;
						return (
							<TextField
								fullWidth
								isRequired
								isInvalid={Boolean(errMsg)}
								value={field.state.value}
								onChange={field.handleChange}
							>
								<Label>表单标题</Label>
								<Input
									placeholder="例如：3月车间安全隐患整改收集"
									onBlur={field.handleBlur}
								/>
								{errMsg && <FieldError>{errMsg}</FieldError>}
							</TextField>
						);
					}}
				</form.Field>

				<form.Field name="description">
					{(field) => (
						<TextField
							fullWidth
							value={field.state.value}
							onChange={field.handleChange}
						>
							<Label>填报说明（可选）</Label>
							<TextArea
								rows={3}
								placeholder="展示在手机填报页顶部，可写整改要求与截止时间"
								className="resize-none"
								onBlur={field.handleBlur}
							/>
						</TextField>
					)}
				</form.Field>

				<form.Field name="status">
					{(field) => (
						<AppSelect
							label="收集状态"
							options={FORM_STATUS_OPTIONS}
							value={field.state.value}
							onChange={(val) => field.handleChange(val as FormStatus)}
						/>
					)}
				</form.Field>

				<form.Field name="passcode">
					{(field) => {
						const errMsg =
							typeof field.state.meta.errors[0] === "string"
								? field.state.meta.errors[0]
								: field.state.meta.errors[0]?.message;
						return (
							<TextField
								fullWidth
								isInvalid={Boolean(errMsg)}
								value={field.state.value}
								onChange={field.handleChange}
							>
								<Label>访问口令（可选，4–16 位）</Label>
								<Input
									placeholder={
										editing?.has_passcode
											? "已设置口令；留空保持不变，输入新值可覆盖"
											: "留空表示免口令直进"
									}
									onBlur={field.handleBlur}
								/>
								{errMsg && <FieldError>{errMsg}</FieldError>}
							</TextField>
						);
					}}
				</form.Field>

				<form.Field name="require_rectification_note">
					{(field) => (
						<div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-default/30 px-3.5 py-3">
							<div>
								<p className="text-sm font-medium text-foreground">
									要求必填整改文字说明
								</p>
								<p className="text-xs text-muted">
									开启后责任人除上传照片外还须填写整改文字
								</p>
							</div>
							<Switch
								aria-label="要求必填整改文字说明"
								isSelected={field.state.value}
								onChange={field.handleChange}
							>
								<Switch.Content>
									<Switch.Control>
										<Switch.Thumb />
									</Switch.Control>
								</Switch.Content>
							</Switch>
						</div>
					)}
				</form.Field>
			</form>
		</DialogShell>
	);
}
