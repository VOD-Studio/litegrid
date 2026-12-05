import type { AssigneeDTO, IssueDTO } from "@entities/form/model/types";
import { Button, Input, TextArea } from "@heroui/react";
import { DialogShell } from "@shared/ui/DialogShell";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Plus, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCreateIssue, useUpdateIssue } from "../api/forms-api";

export interface QuickAddIssueDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	assignees: AssigneeDTO[];
	/** 预选的责任人 ID（如从进度表某行点添加） */
	defaultAssigneeId?: string;
	/** 传入则进入编辑模式 */
	editing?: IssueDTO | null;
}

/**
 * 桌面端与移动端现场巡检共用的「快速录问题 / 编辑问题」抽屉弹窗：
 * 支持选已有责任人或内联建新责任人、拍照/相册上传 0–9 张原图，以及「保存并继续添加」连续录入。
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
						<label
							htmlFor="issue-assignee"
							className="text-sm font-medium text-zinc-800"
						>
							责任人 <span className="text-red-500">*</span>
						</label>
						{!isEdit && (
							<button
								type="button"
								onClick={() => setUseNewAssignee((v) => !v)}
								className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
							>
								<UserPlus className="size-3.5" />
								{useNewAssignee ? "从已有责任人中选择" : "快速新建责任人"}
							</button>
						)}
					</div>

					{useNewAssignee && !isEdit ? (
						<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
							<Input
								fullWidth
								placeholder="输入姓名（如：张伟）"
								value={newName}
								onChange={(e) => setNewName(e.target.value)}
							/>
							<Input
								fullWidth
								placeholder="区分标签（可选，如：一车间）"
								value={newLabel}
								onChange={(e) => setNewLabel(e.target.value)}
							/>
						</div>
					) : (
						<select
							id="issue-assignee"
							value={assigneeId}
							onChange={(e) => setAssigneeId(e.target.value)}
							className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-blue-500"
						>
							{assignees.length === 0 && (
								<option value="">暂无名单，请点击右上角新建</option>
							)}
							{assignees.map((a) => (
								<option key={a.id} value={a.id}>
									{a.display_name}
								</option>
							))}
						</select>
					)}
				</div>

				<div className="space-y-1.5">
					<label htmlFor="issue-desc" className="block text-sm font-medium text-zinc-800">
						问题描述（与照片至少填一项）
					</label>
					<TextArea
						id="issue-desc"
						fullWidth
						rows={3}
						placeholder="描述具体位置与隐患问题，例如：2号配电箱门未锁闭，底部堆放杂物"
						value={description}
						onChange={(e) => setDescription(e.target.value)}
					/>
				</div>

				<div className="space-y-1.5">
					<span className="block text-sm font-medium text-zinc-800">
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
