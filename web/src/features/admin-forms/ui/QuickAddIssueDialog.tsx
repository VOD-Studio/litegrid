import type { AssigneeDTO, IssueDTO } from "@entities/form/model/types";
import {
	Button,
	Card,
	Checkbox,
	Chip,
	Input,
	Label,
	Tabs,
	TextArea,
	TextField,
} from "@heroui/react";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useCreateIssuesBatch, useUpdateIssue } from "../api/forms-api";

interface DraftIssueItem {
	localId: string;
	description: string;
	photos: UploadedPhotoItem[];
}

function createEmptyDraft(): DraftIssueItem {
	return {
		localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		description: "",
		photos: [],
	};
}

export interface QuickAddIssueDialogProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	assignees: AssigneeDTO[];
	/** 从进度表某行点「加问题」时预选该责任人 */
	defaultAssigneeId?: string;
	/** 传入则进入单条问题编辑模式 */
	editing?: IssueDTO | null;
}

/**
 * 批量下发 / 编辑问题弹窗（HeroUI v3）：
 * - 新建模式支持：向「全部责任人」统一发同一批问题，或「多选指定责任人」，且一次可连续添加多条问题与照片后统一保存；
 * - 编辑模式支持修改单条问题的归属、描述与原图。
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
	const batchCreate = useCreateIssuesBatch(formId);
	const updateIssue = useUpdateIssue(formId);

	// 新建批量模式状态
	const [targetScope, setTargetScope] = useState<"all" | "selected">("all");
	const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
	const [showInlineNew, setShowInlineNew] = useState(false);
	const [newName, setNewName] = useState("");
	const [newLabel, setNewLabel] = useState("");
	const [drafts, setDrafts] = useState<DraftIssueItem[]>([createEmptyDraft()]);

	// 单条编辑模式状态
	const [editAssigneeId, setEditAssigneeId] = useState("");
	const [editDescription, setEditDescription] = useState("");
	const [editPhotos, setEditPhotos] = useState<UploadedPhotoItem[]>([]);

	const assigneeOptions = useMemo(
		() => assignees.map((a) => ({ value: a.id, label: a.display_name })),
		[assignees],
	);

	useEffect(() => {
		if (!open) return;
		if (editing) {
			setEditAssigneeId(editing.assignee_id);
			setEditDescription(editing.description);
			setEditPhotos(
				editing.original_photos.map((p) => ({
					localId: p.media_id,
					mediaId: p.media_id,
					thumbUrl: p.thumb_url,
					fullUrl: p.full_url,
					status: "done",
					progress: 100,
				})),
			);
			return;
		}

		// 若从某人行点击「加问题」，默认切到指定责任人并勾选该人；否则默认下发给全部责任人
		if (defaultAssigneeId) {
			setTargetScope("selected");
			setSelectedAssigneeIds([defaultAssigneeId]);
			setShowInlineNew(false);
		} else if (assignees.length > 0) {
			setTargetScope("all");
			setSelectedAssigneeIds([]);
			setShowInlineNew(false);
		} else {
			setTargetScope("selected");
			setSelectedAssigneeIds([]);
			setShowInlineNew(true);
		}
		setNewName("");
		setNewLabel("");
		setDrafts([createEmptyDraft()]);
	}, [open, editing, defaultAssigneeId, assignees.length]);

	const toggleAssignee = (id: string) => {
		setSelectedAssigneeIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	};

	const updateDraft = (localId: string, updater: (prev: DraftIssueItem) => DraftIssueItem) => {
		setDrafts((prev) => prev.map((d) => (d.localId === localId ? updater(d) : d)));
	};

	const removeDraft = (localId: string) => {
		setDrafts((prev) => (prev.length <= 1 ? prev : prev.filter((d) => d.localId !== localId)));
	};

	const hasUploading = isEdit
		? editPhotos.some((p) => p.status === "uploading")
		: drafts.some((d) => d.photos.some((p) => p.status === "uploading"));

	const hasUploadError = isEdit
		? editPhotos.some((p) => p.status === "error")
		: drafts.some((d) => d.photos.some((p) => p.status === "error"));

	const pending = batchCreate.isPending || updateIssue.isPending;

	const targetCount = useMemo(() => {
		const extra = showInlineNew && newName.trim() ? 1 : 0;
		if (targetScope === "all") return assignees.length + extra;
		return selectedAssigneeIds.length + extra;
	}, [targetScope, assignees.length, selectedAssigneeIds.length, showInlineNew, newName]);

	const handleSubmit = async () => {
		if (hasUploading) {
			toast.error("请等待照片上传完成后再保存");
			return;
		}
		if (hasUploadError) {
			toast.error("存在上传失败的照片，请重试或删除后再保存");
			return;
		}

		try {
			if (isEdit && editing) {
				const photoIds = editPhotos
					.map((p) => p.mediaId)
					.filter((id): id is string => Boolean(id));
				if (!editDescription.trim() && photoIds.length === 0) {
					toast.error("问题描述与问题原图至少填写一项");
					return;
				}
				await updateIssue.mutateAsync({
					issueId: editing.id,
					assignee_id: editAssigneeId,
					description: editDescription.trim(),
					photo_ids: photoIds,
				});
				toast.success("问题项已更新");
				onClose();
				return;
			}

			if (targetCount === 0) {
				toast.error("请至少选择一位责任人（或先导入名单 / 新建责任人）");
				return;
			}

			const issuePayload: Array<{ description: string; photo_ids: string[] }> = [];
			for (let i = 0; i < drafts.length; i++) {
				const d = drafts[i];
				const photoIds = d.photos
					.map((p) => p.mediaId)
					.filter((id): id is string => Boolean(id));
				if (!d.description.trim() && photoIds.length === 0) {
					toast.error(`第 ${i + 1} 条问题的内容和原图不能同时为空`);
					return;
				}
				issuePayload.push({ description: d.description.trim(), photo_ids: photoIds });
			}

			const res = await batchCreate.mutateAsync({
				target_scope: targetScope,
				assignee_ids: targetScope === "selected" ? selectedAssigneeIds : undefined,
				new_assignee_name: showInlineNew ? newName.trim() : "",
				new_assignee_label: showInlineNew ? newLabel.trim() : "",
				issues: issuePayload,
			});

			toast.success(
				`已向 ${res.assignee_count} 位责任人下发 ${res.issue_count} 条问题（共生成 ${res.created_count} 条待整改项）`,
			);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存问题失败");
		}
	};

	return (
		<DialogShell
			open={open}
			onClose={onClose}
			title={isEdit ? "编辑问题项" : "批量添加 / 下发问题"}
			description={
				isEdit
					? "修改问题归属、描述或问题原图"
					: "支持一次性给「全部责任人」或「指定多人」同时下发 1 条或多条相同问题"
			}
			size="lg"
			mobileSheet
			footer={
				<div className="flex w-full flex-wrap items-center justify-between gap-2">
					{!isEdit ? (
						<span className="text-xs text-muted">
							{targetCount > 0
								? `预计下发：${targetCount} 人 × ${drafts.length} 题 = ${targetCount * drafts.length} 条`
								: "请先选择下发对象"}
						</span>
					) : (
						<span />
					)}
					<div className="flex items-center gap-2">
						<Button variant="outline" onPress={onClose} isDisabled={pending}>
							取消
						</Button>
						<Button
							variant="primary"
							onPress={() => void handleSubmit()}
							isDisabled={pending || hasUploading}
						>
							{pending
								? "正在保存..."
								: isEdit
									? "保存修改"
									: `统一保存下发（${drafts.length} 题）`}
						</Button>
					</div>
				</div>
			}
		>
			{isEdit ? (
				<div className="space-y-4">
					<AppSelect
						label="责任人"
						options={assigneeOptions}
						value={editAssigneeId}
						onChange={setEditAssigneeId}
					/>
					<TextField fullWidth value={editDescription} onChange={setEditDescription}>
						<Label>问题描述（与照片至少填一项）</Label>
						<TextArea rows={3} className="resize-none" />
					</TextField>
					<div className="space-y-1.5">
						<span className="block text-sm font-medium text-foreground">
							问题现场原图（0–9 张）
						</span>
						<MobilePhotoUploader
							uploadUrl={`/api/v1/admin/forms/${formId}/media`}
							value={editPhotos}
							onChange={setEditPhotos}
							maxCount={9}
							disabled={pending}
							compact
						/>
					</div>
				</div>
			) : (
				<div className="space-y-5">
					{/* 1. 选择下发范围：全部责任人 / 指定多人 / 同时新建 */}
					<div className="space-y-3">
						<div className="flex items-center justify-between">
							<span className="text-sm font-semibold text-foreground">
								1. 选择下发对象
							</span>
							<Button
								size="sm"
								variant="ghost"
								onPress={() => setShowInlineNew((v) => !v)}
								className="h-7 px-2 text-xs text-accent"
							>
								<UserPlus className="size-3.5" />
								{showInlineNew ? "收起新建责任人" : "同时新建责任人"}
							</Button>
						</div>

						{assignees.length > 0 && (
							<Tabs
								selectedKey={targetScope}
								onSelectionChange={(k) =>
									setTargetScope(String(k) as "all" | "selected")
								}
								className="w-full"
							>
								<Tabs.ListContainer>
									<Tabs.List aria-label="下发对象范围">
										<Tabs.Tab id="all">
											<Users className="size-3.5" />
											全部责任人（{assignees.length} 人）
											<Tabs.Indicator />
										</Tabs.Tab>
										<Tabs.Tab id="selected">
											指定责任人（已选 {selectedAssigneeIds.length} 人）
											<Tabs.Indicator />
										</Tabs.Tab>
									</Tabs.List>
								</Tabs.ListContainer>

								<Tabs.Panel id="all" className="pt-2.5">
									<div className="rounded-xl border border-border bg-default/35 px-3.5 py-2.5 text-xs text-muted">
										以下所有问题将一次性下发给本表单内的全部{" "}
										<strong className="text-foreground">
											{assignees.length}
										</strong>{" "}
										位责任人，每人独立提交各自的整改照片并单独统计进度。
									</div>
								</Tabs.Panel>

								<Tabs.Panel id="selected" className="space-y-2 pt-2.5">
									<div className="flex items-center justify-between text-xs text-muted">
										<span>勾选要接收这批问题的责任人（支持单选或多选）：</span>
										<div className="flex items-center gap-2">
											<button
												type="button"
												onClick={() =>
													setSelectedAssigneeIds(
														assignees.map((a) => a.id),
													)
												}
												className="text-accent hover:underline"
											>
												全选
											</button>
											<button
												type="button"
												onClick={() => setSelectedAssigneeIds([])}
												className="hover:underline"
											>
												清空
											</button>
										</div>
									</div>
									<div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-border p-2.5 sm:grid-cols-3">
										{assignees.map((a) => (
											<Checkbox
												key={a.id}
												isSelected={selectedAssigneeIds.includes(a.id)}
												onChange={() => toggleAssignee(a.id)}
												className="rounded-lg px-2 py-1.5 hover:bg-default/50"
											>
												<Checkbox.Content>
													<Checkbox.Control>
														<Checkbox.Indicator />
													</Checkbox.Control>
													<span className="truncate text-xs text-foreground">
														{a.display_name}
													</span>
												</Checkbox.Content>
											</Checkbox>
										))}
									</div>
								</Tabs.Panel>
							</Tabs>
						)}

						{showInlineNew && (
							<div className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-default/25 p-3 sm:grid-cols-2">
								<TextField fullWidth value={newName} onChange={setNewName}>
									<Label className="text-xs">新责任人姓名 *</Label>
									<Input placeholder="输入姓名（如：张伟）" />
								</TextField>
								<TextField fullWidth value={newLabel} onChange={setNewLabel}>
									<Label className="text-xs">区分标签（可选）</Label>
									<Input placeholder="如：一车间 / 工号" />
								</TextField>
							</div>
						)}
					</div>

					{/* 2. 一次性录入多条问题与原图 */}
					<div className="space-y-3">
						<div className="flex items-center justify-between">
							<div className="flex items-center gap-2">
								<span className="text-sm font-semibold text-foreground">
									2. 添加问题内容
								</span>
								<Chip size="sm" variant="soft" color="accent">
									共 {drafts.length} 条
								</Chip>
							</div>
							<Button
								size="sm"
								variant="secondary"
								onPress={() => setDrafts((prev) => [...prev, createEmptyDraft()])}
								isDisabled={pending || drafts.length >= 50}
							>
								<Plus className="size-3.5" />
								再加一条问题
							</Button>
						</div>

						<div className="space-y-3">
							{drafts.map((item, idx) => (
								<Card key={item.localId} variant="secondary">
									<Card.Header className="flex-row items-center justify-between pb-1.5">
										<span className="text-xs font-semibold text-foreground">
											问题 #{String(idx + 1).padStart(2, "0")}
										</span>
										{drafts.length > 1 && (
											<Button
												size="sm"
												variant="ghost"
												isIconOnly
												onPress={() => removeDraft(item.localId)}
												aria-label={`删除第 ${idx + 1} 条问题`}
												className="size-7"
											>
												<Trash2 className="size-3.5 text-danger" />
											</Button>
										)}
									</Card.Header>
									<Card.Content className="space-y-3 pt-1">
										<TextField
											fullWidth
											value={item.description}
											onChange={(val) =>
												updateDraft(item.localId, (prev) => ({
													...prev,
													description: val,
												}))
											}
										>
											<Label className="text-xs text-muted">
												问题描述（与下方原图至少填一项）
											</Label>
											<TextArea
												rows={2}
												placeholder="例如：检查配电箱门是否锁闭、通道是否畅通"
												className="resize-none text-sm"
											/>
										</TextField>

										<MobilePhotoUploader
											uploadUrl={`/api/v1/admin/forms/${formId}/media`}
											value={item.photos}
											onChange={(nextPhotos) =>
												updateDraft(item.localId, (prev) => ({
													...prev,
													photos: nextPhotos,
												}))
											}
											maxCount={9}
											disabled={pending}
											compact
										/>
									</Card.Content>
								</Card>
							))}
						</div>

						<Button
							variant="outline"
							fullWidth
							onPress={() => setDrafts((prev) => [...prev, createEmptyDraft()])}
							isDisabled={pending || drafts.length >= 50}
						>
							<Plus className="size-4" />
							继续增加一条问题
						</Button>
					</div>
				</div>
			)}
		</DialogShell>
	);
}
