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
import { cn } from "@shared/lib/cn";
import { AppSelect } from "@shared/ui/AppSelect";
import { DialogShell } from "@shared/ui/DialogShell";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	type BatchIssueDraftPayload,
	useCreateIssuesBatch,
	useUpdateIssue,
} from "../api/forms-api";

type BatchTargetScope = "all" | "selected" | "per_item" | "unassigned";
type ItemTargetScope = "all" | "selected" | "unassigned";

const UNASSIGNED_OPTION_VALUE = "__unassigned__";

interface DraftIssueItem {
	localId: string;
	title: string;
	description: string;
	photos: UploadedPhotoItem[];
	itemScope: ItemTargetScope;
	itemAssigneeIds: string[];
}

function createEmptyDraft(defaultItemScope: ItemTargetScope = "selected"): DraftIssueItem {
	return {
		localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		title: "",
		description: "",
		photos: [],
		itemScope: defaultItemScope,
		itemAssigneeIds: [],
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
 * - 新建模式支持：统一发给「全部责任人」、统一发给「指定多人」、「逐条分别指派」（如部分给 A、部分给 B、部分不指派）以及「暂不指派」；
 * - 编辑模式支持修改单条问题的归属（含清空为待认领）、标题、描述与原图。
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
	const [targetScope, setTargetScope] = useState<BatchTargetScope>("all");
	const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
	const [showInlineNew, setShowInlineNew] = useState(false);
	const [newName, setNewName] = useState("");
	const [newLabel, setNewLabel] = useState("");
	const [drafts, setDrafts] = useState<DraftIssueItem[]>([createEmptyDraft()]);

	// 单条编辑模式状态
	const [editAssigneeId, setEditAssigneeId] = useState(UNASSIGNED_OPTION_VALUE);
	const [editTitle, setEditTitle] = useState("");
	const [editDescription, setEditDescription] = useState("");
	const [editPhotos, setEditPhotos] = useState<UploadedPhotoItem[]>([]);

	const assigneeOptions = useMemo(
		() => [
			{
				value: UNASSIGNED_OPTION_VALUE,
				label: "暂不指派（待认领）",
				description: "放入待认领池，任意人员均可在分享页认领",
			},
			...assignees.map((a) => ({ value: a.id, label: a.display_name })),
		],
		[assignees],
	);

	useEffect(() => {
		if (!open) return;
		if (editing) {
			setEditAssigneeId(editing.assignee_id ?? UNASSIGNED_OPTION_VALUE);
			setEditTitle(editing.title ?? "");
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

		if (defaultAssigneeId === "unassigned") {
			setTargetScope("unassigned");
			setSelectedAssigneeIds([]);
			setShowInlineNew(false);
		} else if (defaultAssigneeId) {
			setTargetScope("selected");
			setSelectedAssigneeIds([defaultAssigneeId]);
			setShowInlineNew(false);
		} else if (assignees.length > 0) {
			setTargetScope("all");
			setSelectedAssigneeIds([]);
			setShowInlineNew(false);
		} else {
			setTargetScope("unassigned");
			setSelectedAssigneeIds([]);
			setShowInlineNew(false);
		}
		setNewName("");
		setNewLabel("");
		setDrafts([createEmptyDraft(assignees.length > 0 ? "selected" : "unassigned")]);
	}, [open, editing, defaultAssigneeId, assignees.length]);

	const toggleAssignee = (id: string) => {
		setSelectedAssigneeIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	};

	const updateDraft = (localId: string, updater: (prev: DraftIssueItem) => DraftIssueItem) => {
		setDrafts((prev) => prev.map((d) => (d.localId === localId ? updater(d) : d)));
	};

	const toggleDraftAssignee = (localId: string, assigneeId: string) => {
		updateDraft(localId, (prev) => ({
			...prev,
			itemScope: "selected",
			itemAssigneeIds: prev.itemAssigneeIds.includes(assigneeId)
				? prev.itemAssigneeIds.filter((x) => x !== assigneeId)
				: [...prev.itemAssigneeIds, assigneeId],
		}));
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

	const previewSummary = useMemo(() => {
		const extra = showInlineNew && newName.trim() ? 1 : 0;
		if (targetScope === "unassigned") {
			return {
				ready: true,
				totalRecords: drafts.length,
				text: `预计创建：${drafts.length} 条未指派（待认领）问题`,
			};
		}
		if (targetScope === "all") {
			const cnt = assignees.length + extra;
			return {
				ready: cnt > 0,
				totalRecords: cnt * drafts.length,
				text:
					cnt > 0
						? `预计下发：${cnt} 人 × ${drafts.length} 题 = ${cnt * drafts.length} 条`
						: "请先选择下发对象",
			};
		}
		if (targetScope === "selected") {
			const cnt = selectedAssigneeIds.length + extra;
			return {
				ready: cnt > 0,
				totalRecords: cnt * drafts.length,
				text:
					cnt > 0
						? `预计下发：${cnt} 人 × ${drafts.length} 题 = ${cnt * drafts.length} 条`
						: "请至少勾选一位责任人",
			};
		}
		// per_item
		let total = 0;
		let unassignedCnt = 0;
		let missingCount = 0;
		for (const d of drafts) {
			if (d.itemScope === "unassigned") {
				total += 1;
				unassignedCnt += 1;
			} else if (d.itemScope === "all") {
				const cnt = assignees.length + extra;
				if (cnt === 0) missingCount += 1;
				total += cnt;
			} else {
				const cnt = d.itemAssigneeIds.length + extra;
				if (cnt === 0) missingCount += 1;
				total += cnt;
			}
		}
		return {
			ready: missingCount === 0 && total > 0,
			totalRecords: total,
			text:
				missingCount > 0
					? `还有 ${missingCount} 条问题未指定责任人（可改选「暂不指派」）`
					: `预计生成：共 ${total} 条${unassignedCnt > 0 ? `（含 ${unassignedCnt} 条待认领）` : ""}`,
		};
	}, [targetScope, assignees.length, selectedAssigneeIds.length, showInlineNew, newName, drafts]);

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
				if (!editTitle.trim() && !editDescription.trim() && photoIds.length === 0) {
					toast.error("问题标题、描述与现场原图至少填写一项");
					return;
				}
				const isClearing = editAssigneeId === UNASSIGNED_OPTION_VALUE;
				await updateIssue.mutateAsync({
					issueId: editing.id,
					assignee_id: isClearing ? null : editAssigneeId,
					clear_assignee: isClearing,
					title: editTitle.trim(),
					description: editDescription.trim(),
					photo_ids: photoIds,
				});
				toast.success("问题项已更新");
				onClose();
				return;
			}

			if (!previewSummary.ready) {
				toast.error(previewSummary.text || "请先选择下发对象");
				return;
			}

			const issuePayload: BatchIssueDraftPayload[] = [];
			for (let i = 0; i < drafts.length; i++) {
				const d = drafts[i];
				const photoIds = d.photos
					.map((p) => p.mediaId)
					.filter((id): id is string => Boolean(id));
				const trimmedTitle = d.title.trim();
				const trimmedDesc = d.description.trim();
				if (!trimmedTitle && !trimmedDesc && photoIds.length === 0) {
					toast.error(`第 ${i + 1} 条问题的标题、内容和原图不能同时为空`);
					return;
				}
				const item: BatchIssueDraftPayload = {
					...(trimmedTitle ? { title: trimmedTitle } : {}),
					description: trimmedDesc,
					photo_ids: photoIds,
				};
				if (targetScope === "per_item") {
					item.target_scope = d.itemScope;
					if (d.itemScope === "selected") {
						item.assignee_ids = d.itemAssigneeIds;
					}
				}
				issuePayload.push(item);
			}

			const res = await batchCreate.mutateAsync({
				target_scope: targetScope,
				assignee_ids: targetScope === "selected" ? selectedAssigneeIds : undefined,
				new_assignee_name: showInlineNew ? newName.trim() : "",
				new_assignee_label: showInlineNew ? newLabel.trim() : "",
				issues: issuePayload,
			});

			const unassignedPart =
				res.unassigned_count && res.unassigned_count > 0
					? `，其中 ${res.unassigned_count} 条暂未指派`
					: "";
			toast.success(
				res.assignee_count > 0
					? `已下发 ${res.issue_count} 条问题给 ${res.assignee_count} 位责任人（共生成 ${res.created_count} 条${unassignedPart}）`
					: `已新增 ${res.created_count} 条待认领问题`,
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
					? "修改问题归属（可设为待认领）、标题、描述或问题原图"
					: "支持统一发给全部/指定责任人、逐条分别指派（A/B 混排），或暂不指派放入待认领池"
			}
			size="lg"
			mobileSheet
			footer={
				<div className="flex w-full flex-wrap items-center justify-between gap-2">
					{!isEdit ? (
						<span className="text-xs text-muted">{previewSummary.text}</span>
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
					<TextField fullWidth value={editTitle} onChange={setEditTitle}>
						<Label>问题标题（可选，用于列表与导出表标题列）</Label>
						<Input maxLength={120} placeholder="例如：一车间配电箱门未锁闭" />
					</TextField>
					<TextField fullWidth value={editDescription} onChange={setEditDescription}>
						<Label>问题描述（标题、描述与照片至少填一项）</Label>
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
					{/* 1. 选择下发方式 */}
					<div className="space-y-3">
						<div className="flex items-center justify-between">
							<span className="text-sm font-semibold text-foreground">
								1. 选择指派方式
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

						<Tabs
							selectedKey={targetScope}
							onSelectionChange={(k) => setTargetScope(String(k) as BatchTargetScope)}
							className="w-full"
						>
							<Tabs.ListContainer>
								<Tabs.List aria-label="下发对象范围">
									{assignees.length > 0 && (
										<Tabs.Tab id="all">
											<Users className="size-3.5" />
											全部责任人（{assignees.length} 人）
											<Tabs.Indicator />
										</Tabs.Tab>
									)}
									{assignees.length > 0 && (
										<Tabs.Tab id="selected">
											指定责任人（{selectedAssigneeIds.length}）
											<Tabs.Indicator />
										</Tabs.Tab>
									)}
									{assignees.length > 0 && (
										<Tabs.Tab id="per_item">
											逐条分别指派
											<Tabs.Indicator />
										</Tabs.Tab>
									)}
									<Tabs.Tab id="unassigned">
										暂不指派
										<Tabs.Indicator />
									</Tabs.Tab>
								</Tabs.List>
							</Tabs.ListContainer>

							<Tabs.Panel id="all" className="pt-2.5">
								<div className="rounded-xl border border-border bg-default/35 px-3.5 py-2.5 text-xs text-muted">
									以下所有问题将一次性下发给本表单内的全部{" "}
									<strong className="text-foreground">{assignees.length}</strong>{" "}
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
												setSelectedAssigneeIds(assignees.map((a) => a.id))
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

							<Tabs.Panel id="per_item" className="pt-2.5">
								<div className="rounded-xl border border-accent/25 bg-accent/5 px-3.5 py-2.5 text-xs text-muted">
									在下方每条问题卡片内单独选择指派对象，可一次把第 1 题指给 A、第
									2 题指给 B、第 3 题设为「暂不指派」。
								</div>
							</Tabs.Panel>

							<Tabs.Panel id="unassigned" className="pt-2.5">
								<div className="rounded-xl border border-border bg-default/35 px-3.5 py-2.5 text-xs text-muted">
									这批问题将直接进入「待认领 /
									未指派」池，后续可由管理员重新指派，或在分享页由责任人主动认领。
								</div>
							</Tabs.Panel>
						</Tabs>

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
								onPress={() =>
									setDrafts((prev) => [
										...prev,
										createEmptyDraft(
											assignees.length > 0 ? "selected" : "unassigned",
										),
									])
								}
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
										{targetScope === "per_item" && (
											<div className="space-y-2 rounded-xl border border-border bg-white p-2.5">
												<div className="flex flex-wrap items-center justify-between gap-2">
													<span className="text-[11px] font-medium text-muted">
														本题指派给：
													</span>
													<div className="inline-flex rounded-lg border border-border bg-surface-secondary p-0.5 text-[11px]">
														{(
															[
																{
																	key: "selected",
																	label: "指定人",
																},
																{ key: "all", label: "全员" },
																{
																	key: "unassigned",
																	label: "暂不指派",
																},
															] as const
														).map((opt) => (
															<button
																key={opt.key}
																type="button"
																onClick={() =>
																	updateDraft(
																		item.localId,
																		(prev) => ({
																			...prev,
																			itemScope: opt.key,
																		}),
																	)
																}
																className={cn(
																	"rounded-md px-2 py-0.5 font-medium transition",
																	item.itemScope === opt.key
																		? "bg-white text-zinc-950 shadow-2xs"
																		: "text-zinc-500 hover:text-zinc-900",
																)}
															>
																{opt.label}
															</button>
														))}
													</div>
												</div>
												{item.itemScope === "selected" && (
													<div className="flex flex-wrap gap-1.5">
														{assignees.map((a) => {
															const picked =
																item.itemAssigneeIds.includes(a.id);
															return (
																<button
																	key={a.id}
																	type="button"
																	onClick={() =>
																		toggleDraftAssignee(
																			item.localId,
																			a.id,
																		)
																	}
																	aria-label={`问题${idx + 1}指派给${a.display_name}`}
																	aria-pressed={picked}
																	className={cn(
																		"rounded-full border px-2.5 py-0.5 text-xs transition",
																		picked
																			? "border-accent bg-accent text-accent-foreground font-medium"
																			: "border-border bg-surface-secondary/50 text-foreground hover:border-zinc-400",
																	)}
																>
																	{a.display_name}
																</button>
															);
														})}
													</div>
												)}
											</div>
										)}

										<TextField
											fullWidth
											value={item.title}
											onChange={(val) =>
												updateDraft(item.localId, (prev) => ({
													...prev,
													title: val,
												}))
											}
										>
											<Label className="text-xs text-muted">
												问题标题（选填）
											</Label>
											<Input
												maxLength={120}
												placeholder="例如：配电箱门未锁闭"
												className="text-sm"
											/>
										</TextField>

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
												问题描述（标题、描述与下方原图至少填一项）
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
							onPress={() =>
								setDrafts((prev) => [
									...prev,
									createEmptyDraft(
										assignees.length > 0 ? "selected" : "unassigned",
									),
								])
							}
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
