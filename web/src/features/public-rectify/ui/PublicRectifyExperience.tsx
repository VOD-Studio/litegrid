import type { IssueDTO, PublicFormMetaDTO } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import {
	Alert,
	Button,
	Card,
	Chip,
	FieldError,
	Input,
	Label,
	ProgressBar,
	SearchField,
	Separator,
	Spinner,
	TextArea,
	TextField,
} from "@heroui/react";
import { formatDateTime } from "@shared/lib/date";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { useForm } from "@tanstack/react-form";
import { ArrowLeftRight, CheckCircle2, KeyRound, Lock, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	usePublicAssigneeIssues,
	usePublicAssignees,
	usePublicFormMeta,
	useSubmitRectifications,
	useUnlockPublicForm,
} from "../api/public-api";
import { passcodeSchema } from "../model/schema";

interface IssueDraft {
	note: string;
	photos: UploadedPhotoItem[];
	dirty: boolean;
}

export interface PublicRectifyExperienceProps {
	token: string;
	/** 从直达催办链接（?a=<assigneeId>）带入的初始责任人 ID */
	initialAssigneeId?: string;
}

/**
 * 移动端优先的分享填报页（独立极简壳，全量 HeroUI v3 组件）：
 * 呈现为「一份完整表单」——顶部选/切姓名与进度条，中间为连续编号问题区，底部唯一「提交整改」按钮。
 */
export function PublicRectifyExperience({
	token,
	initialAssigneeId,
}: PublicRectifyExperienceProps) {
	const metaQuery = usePublicFormMeta(token);
	const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | null>(
		initialAssigneeId ?? null,
	);
	const [search, setSearch] = useState("");
	const [drafts, setDrafts] = useState<Record<string, IssueDraft>>({});
	const [lightbox, setLightbox] = useState<{
		images: Array<{ url: string; alt?: string }>;
		index: number | null;
	}>({ images: [], index: null });

	const meta = metaQuery.data;
	const unlocked = Boolean(meta?.unlocked);

	const assigneesQuery = usePublicAssignees(token, unlocked);
	const issuesQuery = usePublicAssigneeIssues(token, selectedAssigneeId, unlocked);
	const submitMutation = useSubmitRectifications(token, selectedAssigneeId ?? "");

	useEffect(() => {
		const issues = issuesQuery.data?.issues;
		if (!issues) return;
		setDrafts((prev) => {
			const next: Record<string, IssueDraft> = {};
			for (const iss of issues) {
				const existing = prev[iss.id];
				if (existing?.dirty) {
					next[iss.id] = existing;
				} else {
					next[iss.id] = {
						note: iss.rectification?.note ?? "",
						photos: (iss.rectification?.photos ?? []).map((p) => ({
							localId: p.media_id,
							mediaId: p.media_id,
							thumbUrl: p.thumb_url,
							fullUrl: p.full_url,
							status: "done",
							progress: 100,
						})),
						dirty: false,
					};
				}
			}
			return next;
		});
	}, [issuesQuery.data?.issues]);

	const filteredAssignees = useMemo(() => {
		const list = assigneesQuery.data ?? [];
		const q = search.trim().toLowerCase();
		if (!q) return list;
		return list.filter(
			(item) =>
				item.assignee.name.toLowerCase().includes(q) ||
				item.assignee.label.toLowerCase().includes(q),
		);
	}, [assigneesQuery.data, search]);

	const issues: IssueDTO[] = issuesQuery.data?.issues ?? [];

	// 汇总所有待提交或已修改且带照片的问题（支持部分提交与重新提交被退回项）
	const submittableIssueIds = useMemo(() => {
		return issues
			.filter((iss) => {
				const d = drafts[iss.id];
				if (!d) return false;
				const hasPhotos = d.photos.some((p) => Boolean(p.mediaId));
				return d.dirty || (iss.status === "rejected" && hasPhotos);
			})
			.map((iss) => iss.id);
	}, [issues, drafts]);

	const dirtyCount = useMemo(() => Object.values(drafts).filter((d) => d.dirty).length, [drafts]);

	if (metaQuery.isLoading) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-6">
				<div className="flex items-center gap-2.5 text-sm text-muted">
					<Spinner size="sm" />
					正在加载表单...
				</div>
			</div>
		);
	}

	if (metaQuery.isError || !meta) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-4">
				<Card className="w-full max-w-sm">
					<Card.Content className="flex flex-col items-center py-8 text-center">
						<div className="mb-3 flex size-12 items-center justify-center rounded-full bg-default text-muted">
							<Lock className="size-5" />
						</div>
						<Card.Title className="text-base">链接无效或暂未开放</Card.Title>
						<Card.Description className="mt-1.5 text-sm">
							请联系管理员确认分享链接是否已重置，或表单是否已开启收集。
						</Card.Description>
					</Card.Content>
				</Card>
			</div>
		);
	}

	if (meta.requires_passcode && !meta.unlocked) {
		return <PasscodeGate token={token} meta={meta} />;
	}

	const isClosed = meta.status === "closed";

	const updateDraft = (issueId: string, updater: (prev: IssueDraft) => IssueDraft) => {
		setDrafts((prev) => {
			const cur = prev[issueId] ?? { note: "", photos: [], dirty: false };
			return { ...prev, [issueId]: updater(cur) };
		});
	};

	const handleSubmitForm = async () => {
		if (!selectedAssigneeId || isClosed) return;

		const allDrafts = Object.values(drafts);
		if (allDrafts.some((d) => d.photos.some((p) => p.status === "uploading"))) {
			toast.error("仍有照片正在上传中，请稍候片刻再提交");
			return;
		}
		if (allDrafts.some((d) => d.photos.some((p) => p.status === "error"))) {
			toast.error("存在上传失败的照片，请点击重试或删除");
			return;
		}

		// 若用户有主动改动，则提交所有改动项；否则提交所有处于未整改/退回且已上传照片的项
		const candidateIds =
			submittableIssueIds.length > 0
				? submittableIssueIds
				: issues
						.filter((iss) => {
							const d = drafts[iss.id];
							return Boolean(d?.photos.some((p) => Boolean(p.mediaId)));
						})
						.map((iss) => iss.id);

		const payload: Array<{ issue_id: string; note: string; photo_ids: string[] }> = [];
		for (const issueId of candidateIds) {
			const d = drafts[issueId];
			if (!d) continue;
			const photoIds = d.photos
				.map((p) => p.mediaId)
				.filter((id): id is string => Boolean(id));
			if (photoIds.length === 0) {
				if (d.dirty) {
					toast.error("已编辑的问题请至少上传 1 张整改照片");
					return;
				}
				continue;
			}
			if (meta.require_rectification_note && !d.note.trim()) {
				toast.error("该表单要求填写整改文字说明，请补充后再提交");
				return;
			}
			payload.push({
				issue_id: issueId,
				note: d.note.trim(),
				photo_ids: photoIds,
			});
		}

		if (payload.length === 0) {
			toast.error("请先为至少一条问题上传整改照片后再提交");
			return;
		}

		try {
			await submitMutation.mutateAsync(payload);
			setDrafts((prev) => {
				const next = { ...prev };
				for (const item of payload) {
					if (next[item.issue_id]) {
						next[item.issue_id] = { ...next[item.issue_id], dirty: false };
					}
				}
				return next;
			});
			toast.success(`已提交 ${payload.length} 条整改记录`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "提交整改失败");
		}
	};

	// 第一步：选择自己的姓名进入填报
	if (!selectedAssigneeId) {
		return (
			<div className="min-h-dvh bg-[#f4f5f7] pb-10">
				<div className="mx-auto max-w-lg space-y-4 px-4 pt-5">
					<Card className="overflow-hidden border-t-4 border-t-accent">
						<Card.Header className="gap-1.5">
							<div className="flex items-start justify-between gap-2">
								<div className="space-y-1">
									<Chip size="sm" color="accent" variant="soft">
										问题整改收集表
									</Chip>
									<Card.Title className="text-xl font-semibold tracking-tight">
										{meta.title}
									</Card.Title>
								</div>
								{isClosed && (
									<Chip size="sm" color="warning" variant="soft">
										已关闭
									</Chip>
								)}
							</div>
							{meta.description && (
								<Card.Description className="whitespace-pre-wrap text-sm leading-relaxed">
									{meta.description}
								</Card.Description>
							)}
						</Card.Header>
					</Card>

					<Card>
						<Card.Header className="flex-row items-center justify-between pb-2">
							<Card.Title className="text-sm font-semibold">
								选择你的姓名开始填报
							</Card.Title>
							<span className="text-xs text-muted">
								共 {assigneesQuery.data?.length ?? 0} 人
							</span>
						</Card.Header>
						<Card.Content className="space-y-3">
							<SearchField
								aria-label="搜索姓名或部门标签"
								value={search}
								onChange={setSearch}
								fullWidth
							>
								<SearchField.Group>
									<SearchField.SearchIcon />
									<SearchField.Input placeholder="搜索姓名或部门标签..." />
									<SearchField.ClearButton />
								</SearchField.Group>
							</SearchField>

							{assigneesQuery.isLoading ? (
								<div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
									<Spinner size="sm" />
									正在加载名单...
								</div>
							) : filteredAssignees.length === 0 ? (
								<div className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted">
									未找到匹配的姓名
								</div>
							) : (
								<div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
									{filteredAssignees.map(({ assignee, progress }) => {
										const hasRejected = progress.rejected > 0;
										const done =
											progress.total > 0 &&
											progress.rectified === progress.total;
										return (
											<button
												key={assignee.id}
												type="button"
												onClick={() => setSelectedAssigneeId(assignee.id)}
												className="flex min-h-14 w-full items-center justify-between bg-surface px-3.5 py-3 text-left transition hover:bg-default/60 active:bg-default"
											>
												<div className="min-w-0 pr-3">
													<p className="truncate text-sm font-medium text-foreground">
														{assignee.display_name}
													</p>
													<p className="mt-0.5 text-xs text-muted">
														{progress.total === 0
															? "暂无待整改问题"
															: hasRejected
																? `${progress.rejected} 条被退回需重改`
																: done
																	? `已完成全部 ${progress.total} 条整改`
																	: `已整改 ${progress.rectified} / ${progress.total} 条`}
													</p>
												</div>
												<Chip
													size="sm"
													variant="soft"
													color={
														hasRejected
															? "danger"
															: done
																? "success"
																: "default"
													}
												>
													{progress.total === 0
														? "无问题"
														: hasRejected
															? "需重改"
															: done
																? "已完成"
																: `${progress.rectified}/${progress.total}`}
												</Chip>
											</button>
										);
									})}
								</div>
							)}
						</Card.Content>
					</Card>
				</div>
			</div>
		);
	}

	const assigneeData = issuesQuery.data;

	return (
		<div className="min-h-dvh bg-[#f4f5f7] pb-28">
			{/* 顶部吸顶表单头：展示表单名、当前身份、切换按钮与 HeroUI 进度条 */}
			<header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur-md">
				<div className="mx-auto max-w-lg space-y-2.5 px-4 py-3">
					<div className="flex items-center justify-between gap-3">
						<div className="min-w-0">
							<p className="truncate text-xs text-muted">{meta.title}</p>
							<p className="truncate text-sm font-semibold text-foreground">
								当前身份：{assigneeData?.assignee.display_name ?? "加载中..."}
							</p>
						</div>
						<Button
							size="sm"
							variant="outline"
							onPress={() => {
								setSelectedAssigneeId(null);
								setDrafts({});
							}}
							className="shrink-0 whitespace-nowrap"
						>
							<ArrowLeftRight className="size-3.5" />
							切换姓名
						</Button>
					</div>

					{assigneeData && (
						<ProgressBar
							aria-label="整改进度"
							value={assigneeData.progress.completion_rate}
							color="success"
							size="sm"
							className="w-full"
						>
							<div className="mb-1 flex items-center justify-between text-xs">
								<span className="text-muted">
									整改进度：{assigneeData.progress.rectified} /{" "}
									{assigneeData.progress.total}
								</span>
								<ProgressBar.Output className="font-semibold text-foreground" />
							</div>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
					)}
				</div>
			</header>

			{/* 表单主体：单一连贯表单内按序列出该责任人的所有问题项 */}
			<main className="mx-auto max-w-lg space-y-3.5 px-4 pt-4">
				{meta.description && (
					<div className="rounded-xl bg-surface/80 px-3.5 py-2.5 text-xs leading-relaxed text-muted ring-1 ring-border">
						{meta.description}
					</div>
				)}

				{isClosed && (
					<Alert status="warning">
						<Alert.Indicator />
						<Alert.Content>
							<Alert.Title>该表单已关闭收集</Alert.Title>
							<Alert.Description>
								当前仅支持查看历史提交记录，不可再修改或上传照片。
							</Alert.Description>
						</Alert.Content>
					</Alert>
				)}

				{issuesQuery.isLoading ? (
					<div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
						<Spinner size="sm" />
						正在加载你的待整改问题...
					</div>
				) : issues.length === 0 ? (
					<Card>
						<Card.Content className="flex flex-col items-center py-12 text-center">
							<CheckCircle2 className="size-10 text-success" />
							<Card.Title className="mt-3 text-base">
								目前名下暂无待整改问题
							</Card.Title>
							<Card.Description className="mt-1 text-xs">
								若管理员后续追加新问题，刷新此页面即可看到。
							</Card.Description>
						</Card.Content>
					</Card>
				) : (
					issues.map((iss, index) => {
						const draft = drafts[iss.id] ?? { note: "", photos: [], dirty: false };
						const isRejected = iss.status === "rejected";
						const seq = String(index + 1).padStart(2, "0");

						return (
							<Card
								key={iss.id}
								className={isRejected ? "ring-1 ring-danger/50" : undefined}
							>
								<Card.Header className="flex-row items-center justify-between pb-2">
									<div className="flex items-center gap-2">
										<span className="inline-flex size-6 items-center justify-center rounded-md bg-default text-xs font-semibold text-foreground">
											{seq}
										</span>
										<span className="text-xs font-medium text-muted">
											{draft.dirty
												? "已编辑 · 待底部提交"
												: iss.rectification?.submitted_at
													? `已提交于 ${formatDateTime(iss.rectification.submitted_at)}`
													: "待上传整改照片"}
										</span>
									</div>
									<IssueStatusBadge status={iss.status} />
								</Card.Header>

								<Card.Content className="space-y-3.5 pt-1">
									{isRejected && (
										<Alert status="danger">
											<Alert.Indicator />
											<Alert.Content>
												<Alert.Title>管理员已退回，请重新整改</Alert.Title>
												{iss.rectification?.rejected_reason && (
													<Alert.Description>
														退回原因：
														{iss.rectification.rejected_reason}
													</Alert.Description>
												)}
											</Alert.Content>
										</Alert>
									)}

									{iss.description && (
										<p className="whitespace-pre-wrap text-[15px] leading-relaxed font-medium text-foreground">
											{iss.description}
										</p>
									)}

									{iss.original_photos.length > 0 && (
										<div className="space-y-1.5">
											<p className="text-xs font-medium text-muted">
												问题现场原图（点击放大）
											</p>
											<div className="grid grid-cols-3 gap-2">
												{iss.original_photos.map((photo, pIdx) => (
													<button
														key={photo.media_id}
														type="button"
														onClick={() =>
															setLightbox({
																images: iss.original_photos.map(
																	(x, i) => ({
																		url: x.full_url,
																		alt: `问题原图 ${i + 1}`,
																	}),
																),
																index: pIdx,
															})
														}
														className="aspect-square overflow-hidden rounded-xl border border-border bg-default/40"
													>
														<img
															src={photo.thumb_url}
															alt={`问题原图 ${pIdx + 1}`}
															className="size-full object-cover"
															loading="lazy"
														/>
													</button>
												))}
											</div>
										</div>
									)}

									<Separator />

									<div className="space-y-3">
										<p className="text-xs font-semibold text-foreground">
											整改照片{" "}
											{!isClosed && <span className="text-danger">*</span>}
										</p>

										<MobilePhotoUploader
											uploadUrl={`/api/v1/public/forms/${token}/media`}
											value={draft.photos}
											onChange={(nextPhotos) =>
												updateDraft(iss.id, (prev) => ({
													...prev,
													photos: nextPhotos,
													dirty: true,
												}))
											}
											maxCount={9}
											disabled={isClosed || submitMutation.isPending}
											compact
										/>

										<TextField
											fullWidth
											isDisabled={isClosed || submitMutation.isPending}
											value={draft.note}
											onChange={(val) =>
												updateDraft(iss.id, (prev) => ({
													...prev,
													note: val,
													dirty: true,
												}))
											}
										>
											<Label className="text-xs text-muted">
												整改说明
												{meta.require_rectification_note
													? "（必填）"
													: "（可选）"}
											</Label>
											<TextArea
												rows={2}
												placeholder="简要说明整改情况..."
												className="resize-none text-sm"
											/>
										</TextField>
									</div>
								</Card.Content>
							</Card>
						);
					})
				)}
			</main>

			{/* 全表单唯一底部提交栏（腾讯表单风格：拍完几题随时统一提交，不再每题堆叠按钮） */}
			{!isClosed && issues.length > 0 && (
				<div className="safe-bottom fixed right-0 bottom-0 left-0 z-30 border-t border-border bg-surface/95 px-4 pt-3 backdrop-blur-md">
					<div className="mx-auto flex max-w-lg items-center gap-3">
						<div className="min-w-0 flex-1 text-xs text-muted">
							{dirtyCount > 0 ? (
								<span>
									已修改 <strong className="text-foreground">{dirtyCount}</strong>{" "}
									条问题
								</span>
							) : (
								<span>支持先提交已完成项，后续可随时补充</span>
							)}
						</div>
						<Button
							variant="primary"
							size="md"
							isDisabled={submitMutation.isPending}
							onPress={() => void handleSubmitForm()}
							className="shrink-0 px-6 whitespace-nowrap"
						>
							<Send className="size-4" />
							{submitMutation.isPending
								? "正在提交..."
								: dirtyCount > 0
									? `提交整改（${dirtyCount}）`
									: "提交整改"}
						</Button>
					</div>
				</div>
			)}

			<PhotoLightbox
				images={lightbox.images}
				index={lightbox.index}
				onChange={(idx) => setLightbox((prev) => ({ ...prev, index: idx }))}
			/>
		</div>
	);
}

function PasscodeGate({ token, meta }: { token: string; meta: PublicFormMetaDTO }) {
	const unlock = useUnlockPublicForm(token);
	const form = useForm({
		defaultValues: { passcode: "" },
		validators: { onSubmit: passcodeSchema },
		onSubmit: async ({ value }) => {
			try {
				await unlock.mutateAsync(value.passcode);
				toast.success("验证通过");
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "访问口令错误");
			}
		},
	});

	return (
		<div className="flex min-h-dvh items-center justify-center bg-[#f4f5f7] p-4">
			<Card className="w-full max-w-sm">
				<Card.Header className="gap-2">
					<div className="flex size-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
						<KeyRound className="size-5" />
					</div>
					<Card.Title className="text-lg">{meta.title}</Card.Title>
					<Card.Description>
						该整改表单已开启访问口令保护，请输入口令进入。
					</Card.Description>
				</Card.Header>
				<Card.Content>
					<form
						className="space-y-4"
						onSubmit={(e) => {
							e.preventDefault();
							e.stopPropagation();
							void form.handleSubmit();
						}}
					>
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
										<Label>访问口令</Label>
										<Input autoFocus placeholder="请输入管理员提供的口令" />
										{errMsg && <FieldError>{errMsg}</FieldError>}
									</TextField>
								);
							}}
						</form.Field>

						<Button
							type="submit"
							variant="primary"
							fullWidth
							isDisabled={unlock.isPending}
						>
							{unlock.isPending ? "验证中..." : "进入填报"}
						</Button>
					</form>
				</Card.Content>
			</Card>
		</div>
	);
}
