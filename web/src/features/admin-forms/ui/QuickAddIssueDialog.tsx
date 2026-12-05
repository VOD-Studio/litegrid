import type { AssigneeDTO, IssueDTO } from "@entities/form/model/types";
import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Plus, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useCreateIssue, useUpdateIssue } from "../api/forms-api";

export interface QuickAddIssueDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	assignees: AssigneeDTO[];
	defaultAssigneeId?: string;
	editing?: IssueDTO | null;
}

/**
 * 桌面端与移动端现场巡检共用的「快速录问题 / 编辑问题」弹窗（全量 HeroUI v3 控件）。
 */
export function QuickAddIssueDialog({
	open,
	onClose,
	formId,
	assignees,
	defaultAssigneeId,
	editing,
}: QuickAddIssueDialogProps) {
	const isEdit = Boolean(editing);
	const createIssue = useCreateIssue(formId);
	const updateIssue = useUpdateIssue(formId);

	const [useNewAssignee, setUseNewAssignee] = useState(false);
	const [assigneeId, setAssigneeId] = useState("");
	const [newName, setNewName] = useState("");
	const [newLabel, setNewLabel] = useState("");
	const [description, setDescription] = useState("");
	const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);

	const assigneeOptions = useMemo(
		() => assignees.map((a) => ({ value: a.id, label: a.display_name })),
		[assignees],
	);

	useEffect(() => {
		if (!open) return;
		if (editing) {
			setUseNewAssignee(false);
			setAssigneeId(editing.assignee_id);
			setNewName("");
			setNewLabel("");
			setDescription(editing.description);
			setPhotos(
				editing.original_photos.map((p) => ({
					localId: p.media_id,
					mediaId: p.media_id,
					thumbUrl: p.thumb_url,
					fullUrl: p.full_url,
					status: "done",
					progress: 100,
				})),
			);
		} else {
			const hasAssignees = assignees.length > 0;
			setUseNewAssignee(!hasAssignees);
			setAssigneeId(defaultAssigneeId || assignees[0]?.id || "");
			setNewName("");
			setNewLabel("");
			setDescription("");
			setPhotos([]);
		}
	}, [open, editing, defaultAssigneeId, assignees]);

	const hasUploading = photos.some((p) => p.status === "uploading");
	const hasError = photos.some((p) => p.status === "error");
	const pending = createIssue.isPending || updateIssue.isPending;

	const submit = async (continueAdding: boolean) => {
		if (hasUploading) {
			toast.error("请等待照片上传完成后再保存");
			return;
		}
		if (hasError) {
			toast.error("存在上传失败的照片，请重试或删除后再保存");
			return;
		}
		const photoIds = photos.map((p) => p.mediaId).filter((id): id is string => Boolean(id));
		if (!description.trim() && photoIds.length === 0) {
			toast.error("问题描述与问题原图至少填写一项");
			return;
		}

		try {
			if (isEdit && editing) {
				await updateIssue.mutateAsync({
					issueId: editing.id,
					assignee_id: assigneeId,
					description: description.trim(),
					photo_ids: photoIds,
				});
				toast.success("问题项已更新");
				onClose();
				return;
			}

			if (!useNewAssignee && !assigneeId) {
				toast.error("请选择责任人，或切换到新增责任人");
				return;
			}
			if (useNewAssignee && !newName.trim()) {
				toast.error("请输入新责任人姓名");
				return;
			}

			const created = await createIssue.mutateAsync({
				assignee_id: useNewAssignee ? null : assigneeId,
				new_assignee_name: useNewAssignee ? newName.trim() : "",
				new_assignee_label: useNewAssignee ? newLabel.trim() : "",
				description: description.trim(),
				photo_ids: photoIds,
			});

			if (continueAdding) {
				toast.success("已保存，可继续录入下一条问题");
				setUseNewAssignee(false);
				setAssigneeId(created.assignee_id);
				setNewName("");
				setNewLabel("");
				setDescription("");
				setPhotos([]);
			} else {
				toast.success("已添加新问题");
				onClose();
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存问题失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title={isEdit ? "编辑问题项" : "添加新问题"}
			description={
				isEdit ? "修改问题归属、描述或问题原图" : "随时可给任意责任人追加问题与现场照片"
			}
			size="lg"
			mobileSheet
			footer={
				<>
					<Button variant="outline" onPress={onClose} isDisabled={pending}>
						取消
					</Button>
					{!isEdit && (
						<Button
							variant="secondary"
							onPress={() => void submit(true)}
							isDisabled={pending || hasUploading}
						>
							<Plus className="size-4" />
							保存并继续添加
						</Button>
					)}
					<Button
						variant="primary"
						onPress={() => void submit(false)}
						isDisabled={pending || hasUploading}
					>
						{pending ? "保存中..." : isEdit ? "保存修改" : "保存问题"}
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<div className="space-y-2">
					<div className="flex items-center justify-between">
						<span className="text-sm font-medium text-foreground">
							责任人 <span className="text-danger">*</span>
						</span>
						{!isEdit && assignees.length > 0 && (
							<Button
								size="sm"
								variant="ghost"
								onPress={() => setUseNewAssignee((v) => !v)}
								className="h-7 px-2 text-xs text-accent"
							>
								<UserPlus className="size-3.5" />
								{useNewAssignee ? "从已有责任人选择" : "快速新建责任人"}
							</Button>
						)}
					</div>

					{useNewAssignee && !isEdit ? (
						<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							<TextField fullWidth value={newName} onChange={setNewName}>
								<Label className="sr-only">责任人姓名</Label>
								<Input placeholder="输入姓名（如：张伟）" />
							</TextField>
							<TextField fullWidth value={newLabel} onChange={setNewLabel}>
								<Label className="sr-only">区分标签</Label>
								<Input placeholder="区分标签（可选，如：一车间）" />
							</TextField>
						</div>
					) : (
						<AppSelect
							ariaLabel="选择责任人"
							placeholder="请选择责任人"
							options={assigneeOptions}
							value={assigneeId}
							onChange={setAssigneeId}
						/>
					)}
				</div>

				<TextField fullWidth value={description} onChange={setDescription}>
					<Label>问题描述（与照片至少填一项）</Label>
					<TextArea
						rows={3}
						placeholder="描述具体位置与隐患问题，例如：2号配电箱门未锁闭，底部堆放杂物"
						className="resize-none"
					/>
				</TextField>

				<div className="space-y-1.5">
					<span className="block text-sm font-medium text-foreground">
						问题现场原图（0–9 张）
					</span>
					<MobilePhotoUploader
						uploadUrl={`/api/v1/admin/forms/${formId}/media`}
						value={photos}
						onChange={setPhotos}
						maxCount={9}
						disabled={pending}
						compact
					/>
				</div>
			</div>
		</DialogShell>
	);
}
