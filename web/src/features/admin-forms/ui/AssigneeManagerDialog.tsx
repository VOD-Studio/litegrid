import type { FormSummaryDTO } from "@entities/form/model/types";
import { Button, FieldError, Label, Tabs, TextArea, TextField } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { useForm } from "@tanstack/react-form";
import { Check, Copy, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAdminForms, useBatchPasteAssignees, useCopyAssignees } from "../api/forms-api";
import { batchAssigneeSchema } from "../model/schema";

export interface AssigneeManagerDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
}

/** 批量粘贴责任人名单或从历史表单一键复用名单弹窗（HeroUI Tabs + TextField）。 */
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
			<Tabs
				selectedKey={mode}
				onSelectionChange={(k) => setMode(String(k) as "paste" | "copy")}
				className="w-full"
			>
				<Tabs.ListContainer>
					<Tabs.List aria-label="导入方式">
						<Tabs.Tab id="paste">
							<Users className="size-3.5" />
							粘贴多行名单
							<Tabs.Indicator />
						</Tabs.Tab>
						<Tabs.Tab id="copy">
							<Copy className="size-3.5" />
							从历史表单复制
							<Tabs.Indicator />
						</Tabs.Tab>
					</Tabs.List>
				</Tabs.ListContainer>

				<Tabs.Panel id="paste" className="pt-3">
					<form
						id="batch-assignee-form"
						onSubmit={(e) => {
							e.preventDefault();
							e.stopPropagation();
							void form.handleSubmit();
						}}
					>
						<form.Field name="raw_text">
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
										<Label>
											每行一位，同名可用逗号、制表符或括号附区分标签
										</Label>
										<TextArea
											rows={7}
											placeholder={
												"张三\n张伟（一车间）\n张伟,二车间\n李四\t质检部"
											}
											className="resize-none"
										/>
										{errMsg && <FieldError>{errMsg}</FieldError>}
									</TextField>
								);
							}}
						</form.Field>
					</form>
				</Tabs.Panel>

				<Tabs.Panel id="copy" className="pt-3">
					{otherForms.length === 0 ? (
						<p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted">
							暂无其他历史表单可复制
						</p>
					) : (
						<ScrollArea
							className="max-h-64"
							viewportClassName="space-y-2"
							aria-label="历史表单列表"
						>
							{otherForms.map((f) => {
								const active = sourceFormId === f.id;
								return (
									<button
										key={f.id}
										type="button"
										onClick={() => setSourceFormId(f.id)}
										className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
											active
												? "border-accent bg-accent/5"
												: "border-border hover:bg-default/50"
										}`}
									>
										<div className="min-w-0">
											<p className="truncate text-sm font-medium text-foreground">
												{f.title}
											</p>
											<p className="text-xs text-muted">
												名单 {f.assignee_count} 人
											</p>
										</div>
										{active && (
											<Check className="size-4 shrink-0 text-accent" />
										)}
									</button>
								);
							})}
						</ScrollArea>
					)}
				</Tabs.Panel>
			</Tabs>
		</DialogShell>
	);
}
