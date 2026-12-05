import type { FormSummaryDTO } from "@entities/form/model/types";
import { Button, TextArea } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { useForm } from "@tanstack/react-form";
import { Copy, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAdminForms, useBatchPasteAssignees, useCopyAssignees } from "../api/forms-api";
import { batchAssigneeSchema } from "../model/schema";

export interface AssigneeManagerDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
}

/** 批量粘贴责任人名单或从历史表单一键复用名单弹窗 */
export function AssigneeManagerDialog({ open, onClose, formId }: AssigneeManagerDialogProps) {
	const [mode, setMode] = useState<"paste" | "copy">("paste");
	const [sourceFormId, setSourceFormId] = useState("");
	const { data: allForms = [] } = useAdminForms();
	const pasteMutation = useBatchPasteAssignees(formId);
	const copyMutation = useCopyAssignees(formId);

	const otherForms = allForms.filter((f: FormSummaryDTO) => f.id !== formId);

	const form = useForm({
		defaultValues: { raw_text: "" },
		validators: { onSubmit: batchAssigneeSchema },
		onSubmit: async ({ value }) => {
			try {
				const res = await pasteMutation.mutateAsync(value.raw_text);
				toast.success(
					`成功添加 ${res.created.length} 人${res.skipped > 0 ? `，自动跳过 ${res.skipped} 条重复` : ""}`,
				);
				form.reset();
				onClose();
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "批量导入失败");
			}
		},
	});

	const handleCopyRoster = async () => {
		if (!sourceFormId) {
			toast.error("请先选择一个来源表单");
			return;
		}
		try {
			const res = await copyMutation.mutateAsync(sourceFormId);
			toast.success(
				`已复制 ${res.created.length} 人${res.skipped > 0 ? `（跳过重复 ${res.skipped} 人）` : ""}`,
			);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "复制名单失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="批量添加责任人名单"
			description="支持多行粘贴或一键复用历史表单的责任人名单；同名人员可附加区分标签"
			footer={
				mode === "paste" ? (
					<>
						<Button variant="outline" onPress={onClose}>
							取消
						</Button>
						<Button
							type="submit"
							form="batch-assignee-form"
							variant="primary"
							isDisabled={pasteMutation.isPending}
						>
							{pasteMutation.isPending ? "导入中..." : "导入名单"}
						</Button>
					</>
				) : (
					<>
						<Button variant="outline" onPress={onClose}>
							取消
						</Button>
						<Button
							variant="primary"
							onPress={() => void handleCopyRoster()}
							isDisabled={copyMutation.isPending || !sourceFormId}
						>
							{copyMutation.isPending ? "复制中..." : "复制选中表单名单"}
						</Button>
					</>
				)
			}
		>
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1">
					<button
						type="button"
						onClick={() => setMode("paste")}
						className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
							mode === "paste" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
						}`}
					>
						<Users className="size-3.5" />
						粘贴多行名单
					</button>
					<button
						type="button"
						onClick={() => setMode("copy")}
						className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
							mode === "copy" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
						}`}
					>
						<Copy className="size-3.5" />
						从历史表单复制
					</button>
				</div>

				{mode === "paste" ? (
					<form
						id="batch-assignee-form"
						className="space-y-2"
						onSubmit={(e) => {
							e.preventDefault();
							e.stopPropagation();
							void form.handleSubmit();
						}}
					>
						<form.Field name="raw_text">
							{(field) => (
								<div className="space-y-1.5">
									<label
										htmlFor="paste-names"
										className="block text-xs font-medium text-zinc-700"
									>
										每行一位，同名可用逗号、制表符或括号附区分标签：
									</label>
									<TextArea
										id="paste-names"
										fullWidth
										rows={7}
										placeholder={
											"张三\n张伟（一车间）\n张伟,二车间\n李四\t质检部"
										}
										value={field.state.value}
										onChange={(e) => field.handleChange(e.target.value)}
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
					</form>
				) : (
					<div className="space-y-2">
						{otherForms.length === 0 ? (
							<p className="rounded-xl border border-dashed border-zinc-200 py-8 text-center text-sm text-zinc-500">
								暂无其他历史表单可复制
							</p>
						) : (
							<div className="max-h-64 space-y-2 overflow-y-auto">
								{otherForms.map((f) => (
									<label
										key={f.id}
										className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
											sourceFormId === f.id
												? "border-blue-500 bg-blue-50/40"
												: "border-zinc-200 hover:bg-zinc-50"
										}`}
									>
										<div className="min-w-0">
											<p className="truncate text-sm font-medium text-zinc-900">
												{f.title}
											</p>
											<p className="text-xs text-zinc-500">
												名单 {f.assignee_count} 人
											</p>
										</div>
										<input
											type="radio"
											name="sourceForm"
											checked={sourceFormId === f.id}
											onChange={() => setSourceFormId(f.id)}
											className="size-4 accent-blue-600"
										/>
									</label>
								))}
							</div>
						)}
					</div>
				)}
			</div>
		</DialogShell>
	);
}
