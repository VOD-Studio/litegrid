import type { AssigneeDTO } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { Tip } from "@shared/ui/Tip";
import { ImagePlus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { type BatchIssueDraftPayload, useCreateIssuesBatch } from "../api/forms-api";
import { copiesOf, type IssueTarget, IssueTargetPicker as TargetPicker } from "./IssueTargetPicker";

interface Draft {
	key: string;
	title: string;
	description: string;
	photos: UploadedPhotoItem[];
	target: IssueTarget;
}

let seq = 0;
const newKey = () => `d${Date.now()}-${seq++}`;

export interface AddIssueSheetProps {
	open: boolean;
	onClose: () => void;
	formId: string;
	assignees: AssigneeDTO[];
	/** 从某位责任人行点「加问题」时，默认只发给 TA */
	defaultAssigneeId?: string;
}

/**
 * 添加问题抽屉：紧凑的问题行 + 底部输入框（回车添加，粘贴多行自动拆条）。
 * 每行可单独选择发给谁，一次以 per_item 批量提交。
 */
export function AddIssueSheet({
	open,
	onClose,
	formId,
	assignees,
	defaultAssigneeId,
}: AddIssueSheetProps) {
	const batch = useCreateIssuesBatch(formId);
	const initialTarget = (): IssueTarget =>
		defaultAssigneeId ? { kind: "some", ids: [defaultAssigneeId] } : { kind: "all" };
	const [defTarget, setDefTarget] = useState<IssueTarget>(initialTarget);
	const [drafts, setDrafts] = useState<Draft[]>([]);
	const [expanded, setExpanded] = useState<string | null>(null);
	const [input, setInput] = useState("");
	const [tried, setTried] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 每次打开重置草稿
	useEffect(() => {
		if (!open) return;
		setDefTarget(initialTarget());
		setDrafts([]);
		setExpanded(null);
		setInput("");
		setTried(false);
	}, [open, defaultAssigneeId]);

	const addLines = (lines: string[]) => {
		const rows: Draft[] = lines.map((title) => ({
			key: newKey(),
			title,
			description: "",
			photos: [],
			target: defTarget,
		}));
		setDrafts((d) => [...d, ...rows]);
		setInput("");
		if (lines.length > 1) toast(`已拆成 ${lines.length} 条`);
		return rows;
	};

	const update = (key: string, patch: Partial<Draft>) =>
		setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));

	const valid = (d: Draft) =>
		Boolean(
			d.title.trim() || d.description.trim() || d.photos.some((p) => p.status === "done"),
		);
	const ready = drafts.filter(valid);
	const total = ready.reduce((n, d) => n + copiesOf(d.target, assignees.length), 0);
	const missingTarget = ready.some((d) => d.target.kind === "some" && d.target.ids.length === 0);
	const uploading = drafts.some((d) => d.photos.some((p) => p.status === "uploading"));

	const submit = async () => {
		setTried(true);
		if (!ready.length || missingTarget || uploading) return;
		const issues: BatchIssueDraftPayload[] = ready.map((d) => {
			const photo_ids = d.photos
				.filter((p) => p.status === "done" && p.mediaId)
				.map((p) => p.mediaId as string);
			const base = {
				...(d.title.trim() ? { title: d.title.trim() } : {}),
				description: d.description.trim(),
				photo_ids,
			};
			if (d.target.kind === "some") {
				return { ...base, target_scope: "selected" as const, assignee_ids: d.target.ids };
			}
			return {
				...base,
				target_scope: d.target.kind === "all" ? ("all" as const) : ("unassigned" as const),
			};
		});
		try {
			const res = await batch.mutateAsync({
				target_scope: "per_item",
				new_assignee_name: "",
				new_assignee_label: "",
				issues,
			});
			toast.success(`已添加 ${res.created_count} 条，责任人刷新链接就能看到`);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "添加失败");
		}
	};

	return (
		<Sheet open={open} onClose={onClose} ariaLabel="添加问题">
			<div className="flex shrink-0 items-center gap-2.5 pt-[22px] pr-5 pb-1.5 pl-7">
				<h2 className="flex-1 font-display text-[23px] font-semibold">添加问题</h2>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-[34px] items-center justify-center rounded-full bg-mist text-ink-2 hover:bg-mist-2"
				>
					<X className="size-4" />
				</button>
			</div>
			<div className="flex shrink-0 items-center gap-2 px-7 pt-1.5 pb-3.5 text-[13.5px] text-muted">
				新问题默认发给
				<TargetPicker
					value={defTarget}
					onChange={setDefTarget}
					assignees={assignees}
					label="新问题默认发给"
				/>
				<Tip placement="bottom">
					新加的问题会用这个默认值；每一行右侧也可以单独改成某几个人或先不指派。发给多人时每人各自整改一份。
				</Tip>
			</div>

			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-5 pt-0 pb-5"
				aria-label="待添加问题列表"
			>
				<div className="flex flex-col gap-0.5">
					{drafts.map((d) => {
						const isOpen = expanded === d.key;
						const done = d.photos.filter((p) => p.status === "done");
						const bad = tried && !valid(d);
						const n = copiesOf(d.target, assignees.length);
						return (
							<div
								key={d.key}
								className={cn(
									"lg-rise flex items-start gap-3 rounded-[14px] py-2.5 pr-2.5 pl-2 transition-colors",
									bad ? "bg-st-rej-soft" : isOpen ? "bg-white" : "hover:bg-white",
								)}
							>
								<button
									type="button"
									onClick={() => setExpanded(isOpen ? null : d.key)}
									aria-label="照片与描述"
									aria-expanded={isOpen}
									className="relative flex size-[46px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-paper-2 text-[#8792a2] transition-colors hover:bg-brand-soft hover:text-brand"
								>
									{done[0] ? (
										<>
											<img
												src={done[0].thumbUrl}
												alt=""
												className="size-full object-cover"
											/>
											{done.length > 1 && (
												<span className="num absolute right-[3px] bottom-[3px] flex h-4 min-w-4 items-center justify-center rounded-lg bg-[rgba(15,27,45,0.62)] px-1 text-[10.5px] text-white">
													{done.length}
												</span>
											)}
										</>
									) : (
										<ImagePlus className="size-[19px]" />
									)}
								</button>
								<div className="min-w-0 flex-1">
									<input
										value={d.title}
										onChange={(e) => update(d.key, { title: e.target.value })}
										placeholder="（仅照片的问题可以不写标题）"
										aria-label="问题标题"
										className="mt-0.5 h-6 w-full bg-transparent text-[15px] outline-none placeholder:text-[#8a93a3]"
									/>
									<div className="mt-1 truncate text-[12.5px] text-muted">
										{bad
											? "标题、描述、照片至少填一项"
											: `${done.length ? `${done.length} 张照片` : "无照片"}${d.description.trim() ? " · 有描述" : ""} · ${d.target.kind === "unassigned" ? "进入待认领" : n ? `生成 ${n} 条` : "还没选人"}`}
									</div>
									<div className="lg-collapse" data-open={isOpen}>
										<div className="p-0.5">
											<div className="mt-2.5">
												<MobilePhotoUploader
													uploadUrl={`/api/v1/admin/forms/${formId}/media`}
													value={d.photos}
													onChange={(photos) => update(d.key, { photos })}
													maxCount={9}
													compact
												/>
											</div>
											<textarea
												value={d.description}
												onChange={(e) =>
													update(d.key, { description: e.target.value })
												}
												rows={2}
												placeholder="补充描述（选填）：位置、整改标准…"
												aria-label="问题描述"
												className="mt-2.5 block w-full resize-none rounded-[10px] bg-paper px-3 py-2 text-[13.5px] leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
											/>
										</div>
									</div>
								</div>
								<div className="flex shrink-0 items-center gap-0.5 pt-1">
									<TargetPicker
										value={d.target}
										onChange={(target) => update(d.key, { target })}
										assignees={assignees}
										label="这条发给谁"
										fixedWidth
									/>
									<button
										type="button"
										onClick={() =>
											setDrafts((ds) => ds.filter((x) => x.key !== d.key))
										}
										aria-label="删除这一条"
										className="flex size-[30px] items-center justify-center rounded-lg text-muted hover:bg-mist hover:text-foreground"
									>
										<Trash2 className="size-[15px]" />
									</button>
								</div>
							</div>
						);
					})}
				</div>

				<div className="mt-2.5 flex h-14 items-center gap-2.5 rounded-[14px] bg-white pr-2 pl-3.5 shadow-[var(--shadow-soft)] focus-within:shadow-[inset_0_0_0_1.5px_var(--focus)]">
					<input
						ref={inputRef}
						value={input}
						onChange={(e) => setInput(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.nativeEvent.isComposing) {
								e.preventDefault();
								if (input.trim()) addLines([input.trim()]);
							}
						}}
						onPaste={(e) => {
							const lines = e.clipboardData
								.getData("text")
								.split(/\r?\n/)
								.map((l) => l.trim())
								.filter(Boolean);
							if (lines.length > 1) {
								e.preventDefault();
								addLines(lines);
							}
						}}
						placeholder="写一个问题，按回车添加；粘贴多行会拆成多条"
						aria-label="新问题"
						className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#8792a2]"
					/>
					<button
						type="button"
						onClick={() => {
							const [row] = addLines([input.trim()]);
							setExpanded(row.key);
						}}
						className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] bg-paper-2 px-3 text-[13px] font-medium text-ink-2 hover:bg-mist"
					>
						<ImagePlus className="size-4" />
						先拍照
					</button>
				</div>
				{drafts.length === 0 && (
					<p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
						写一句话就是一条问题；从 Excel 复制多行粘贴进来，会自动拆成多条。
					</p>
				)}
			</ScrollArea>

			<div className="flex shrink-0 items-center gap-3.5 px-7 pt-3.5 pb-4 shadow-[0_-1px_0_rgba(31,30,29,0.06)]">
				<div className="min-w-0 flex-1 leading-snug">
					<div className="font-medium">
						{ready.length ? (
							<>
								<span className="num">{ready.length}</span> 个问题，共生成{" "}
								<span className="num">{total}</span> 条
							</>
						) : (
							"还没有问题"
						)}
					</div>
					<div className="truncate text-[12.5px] text-muted">
						{missingTarget
							? "有问题还没选择发给谁"
							: uploading
								? "照片还在上传…"
								: "每位责任人各自整改一份；先不指派的会进入待认领"}
					</div>
				</div>
				<button
					type="button"
					onClick={onClose}
					className="h-9 rounded-[10px] px-4 font-medium text-ink-2 hover:bg-mist"
				>
					取消
				</button>
				<button
					type="button"
					onClick={() => void submit()}
					disabled={batch.isPending || !ready.length || missingTarget || uploading}
					className="h-[42px] w-[140px] rounded-[10px] bg-brand font-medium text-white transition-colors hover:bg-brand-deep disabled:bg-mist-2 disabled:text-[#8792a2]"
				>
					{batch.isPending
						? "正在添加…"
						: `添加${ready.length ? ` ${ready.length} 个问题` : ""}`}
				</button>
			</div>
		</Sheet>
	);
}
