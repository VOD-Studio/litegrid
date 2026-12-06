import type { AssigneeProgressDTO } from "@entities/form/model/types";
import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useCreatePublicIssue } from "../api/public-api";

const UNASSIGNED_VALUE = "__unassigned__";

export interface PublicAddIssueDialogProps {
	open: boolean;
	onClose: () => void;
	token: string;
	assignees: AssigneeProgressDTO[];
	/** 默认指派给谁；不传或 null 时默认「暂不指派（待认领）」 */
	defaultAssigneeId?: string | null;
	maxPhotos?: number;
}

/** 移动端公开分享页「新增问题」底部弹窗：支持填写标题、描述、现场照片，并指派给指定人或暂不指派。 */
export function PublicAddIssueDialog({
	open,
	onClose,
	token,
	assignees,
	defaultAssigneeId,
	maxPhotos = 6,
}: PublicAddIssueDialogProps) {
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [assigneeId, setAssigneeId] = useState(UNASSIGNED_VALUE);
	const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);

	const createIssue = useCreatePublicIssue(token);

	useEffect(() => {
		if (!open) return;
		setTitle("");
		setDescription("");
		setPhotos([]);
		setAssigneeId(defaultAssigneeId || UNASSIGNED_VALUE);
	}, [open, defaultAssigneeId]);

	const assigneeOptions = useMemo(
		() => [
			{
				value: UNASSIGNED_VALUE,
				label: "暂不指派（放入待认领）",
				description: "任何人均可查看并认领该问题",
			},
			...assignees.map((ap) => ({
				value: ap.assignee.id,
				label: ap.assignee.display_name,
			})),
		],
		[assignees],
	);

	const hasUploading = photos.some((p) => p.status === "uploading");
	const hasUploadError = photos.some((p) => p.status === "error");

	const handleSubmit = async () => {
		if (hasUploading) {
			toast.error("请等待照片上传完成");
			return;
		}
		if (hasUploadError) {
			toast.error("存在上传失败的照片，请删除或重试");
			return;
		}
		const trimmedTitle = title.trim();
		const trimmedDesc = description.trim();
		const photoIds = photos
			.filter((p) => p.status === "done" && Boolean(p.mediaId))
			.map((p) => p.mediaId as string);

		if (!trimmedTitle && !trimmedDesc && photoIds.length === 0) {
			toast.error("问题标题、描述与现场照片至少填写一项");
			return;
		}

		try {
			await createIssue.mutateAsync({
				assignee_id: assigneeId === UNASSIGNED_VALUE ? null : assigneeId,
				title: trimmedTitle,
				description: trimmedDesc,
				photo_ids: photoIds,
			});
			toast.success(
				assigneeId === UNASSIGNED_VALUE
					? "已新增问题并放入「待认领」池"
					: "已新增并指派问题",
			);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "新增问题失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title="新增整改问题"
			description="可将新发现的问题直接指派给某位同事，或暂不指派放入待认领池"
			size="md"
			mobileSheet
			footer={
				<>
					<Button variant="outline" onPress={onClose} isDisabled={createIssue.isPending}>
						取消
					</Button>
					<Button
						variant="primary"
						onPress={() => void handleSubmit()}
						isDisabled={createIssue.isPending || hasUploading}
					>
						<Plus className="size-4" />
						{createIssue.isPending ? "提交中…" : "确认新增"}
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<TextField fullWidth value={title} onChange={setTitle}>
					<Label>问题标题（选填）</Label>
					<Input maxLength={120} placeholder="例如：东门灭火器压力不足" />
				</TextField>

				<TextField fullWidth value={description} onChange={setDescription}>
					<Label>问题描述（标题、描述与照片至少填一项）</Label>
					<TextArea
						rows={3}
						placeholder="描述具体位置、问题现象与整改要求…"
						className="resize-none text-sm"
					/>
				</TextField>

				<AppSelect
					label="指派给"
					options={assigneeOptions}
					value={assigneeId}
					onChange={setAssigneeId}
				/>

				<div className="space-y-1.5">
					<span className="block text-sm font-medium text-foreground">
						现场问题照片（选填，0–{maxPhotos} 张）
					</span>
					<MobilePhotoUploader
						uploadUrl={`/api/v1/public/forms/${token}/media`}
						value={photos}
						onChange={setPhotos}
						maxCount={maxPhotos}
						squareTiles
						disabled={createIssue.isPending}
					/>
				</div>
			</div>
		</DialogShell>
	);
}
