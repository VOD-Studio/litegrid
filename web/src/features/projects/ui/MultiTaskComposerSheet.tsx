import type { AssigneeDTO } from "@entities/form/model/types";
import {
	calcDueDateByDuration,
	calcDurationDays,
	dateInputToISO,
	toISODate,
} from "@entities/project/model/deadline";
import { cn } from "@shared/lib/cn";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Sheet } from "@shared/ui/Sheet";
import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export interface MultiTaskOutputItem {
	title: string;
	description: string;
	photo_ids: string[];
	assignee_id?: string | null;
	start_at: string | null;
	due_at: string | null;
	warn_days_before?: number | null;
	urgent_days_before?: number | null;
}

interface DraftRow {
	key: string;
	title: string;
	assigneeId: string;
	startDate: string;
	durationDays: number;
	dueDate: string;
	description: string;
	photos: UploadedPhotoItem[];
	warnOverride: string;
	urgentOverride: string;
}

export interface MultiTaskComposerSheetProps {
	open: boolean;
	onClose: () => void;
	mode: "admin" | "member";
	uploadUrl: string;
	assignees?: AssigneeDTO[];
	defaultAssigneeId?: string;
	memberDisplayName?: string;
	projectWarnDays?: number;
	projectUrgentDays?: number;
	submitting?: boolean;
	onSubmit: (items: MultiTaskOutputItem[]) => Promise<void>;
}

let rowSeq = 1;
const nextKey = () => `mt-${Date.now()}-${rowSeq++}`;

/**
 * 多任务快速添加抽屉（管理员指派多任务 & 普通用户给自己添加多任务共用）：
 * - 支持顶部默认负责人 + 默认起始日期 + 持续天数自动算截止日；
 * - 支持输入框回车连加、粘贴多行自动拆条；
 * - 每行可展开补充图文说明（文本 + 多张参考图）及管理员独立提醒天数。
 */
export function MultiTaskComposerSheet({
	open,
	onClose,
	mode,
	uploadUrl,
	assignees = [],
	defaultAssigneeId,
	memberDisplayName = "本人",
	projectWarnDays = 5,
	projectUrgentDays = 2,
	submitting = false,
	onSubmit,
}: MultiTaskComposerSheetProps) {
	const todayISO = toISODate(new Date());
	const initialAssignee = defaultAssigneeId || assignees[0]?.id || "";

	const [defAssignee, setDefAssignee] = useState(initialAssignee);
	const [defStart, setDefStart] = useState(todayISO);
	const [defDuration, setDefDuration] = useState(5);
	const [quickInput, setQuickInput] = useState("");
	const [rows, setRows] = useState<DraftRow[]>([]);
	const [expandedKey, setExpandedKey] = useState<string | null>(null);

	const makeRow = (
		title = "",
		assignee = defAssignee,
		start = defStart,
		dur = defDuration,
	): DraftRow => ({
		key: nextKey(),
		title,
		assigneeId: assignee,
		startDate: start,
		durationDays: dur,
		dueDate: calcDueDateByDuration(start, dur),
		description: "",
		photos: [],
		warnOverride: "",
		urgentOverride: "",
	});

	// biome-ignore lint/correctness/useExhaustiveDependencies: 每次打开重置草稿
	useEffect(() => {
		if (!open) return;
		const aId = defaultAssigneeId || assignees[0]?.id || "";
		setDefAssignee(aId);
		setDefStart(todayISO);
		setDefDuration(5);
		setQuickInput("");
		setRows([makeRow("", aId, todayISO, 5)]);
		setExpandedKey(null);
	}, [open, defaultAssigneeId]);

	const addTitles = (titles: string[]) => {
		const clean = titles.map((t) => t.trim()).filter(Boolean);
		if (clean.length === 0) return;
		setRows((prev) => {
			const base = prev.length === 1 && !prev[0].title.trim() ? [] : prev;
			return [...base, ...clean.map((t) => makeRow(t))];
		});
		setQuickInput("");
		if (clean.length > 1) toast(`已自动拆分为 ${clean.length} 条任务`);
	};

	const updateRow = (key: string, patch: Partial<DraftRow>) => {
		setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
	};

	const readyRows = rows.filter((r) => r.title.trim().length > 0);
	const uploading = rows.some((r) => r.photos.some((p) => p.status === "uploading"));

	const handleSubmit = async () => {
		if (readyRows.length === 0) {
			toast.error("请至少填写 1 条任务名称");
			return;
		}
		if (uploading) {
			toast.error("图片仍在上传中，请稍候");
			return;
		}
		for (const r of readyRows) {
			if (r.dueDate < r.startDate) {
				toast.error(`任务「${r.title}」的截止日期不能早于起始日期`);
				return;
			}
			if (mode === "admin" && !r.assigneeId && assignees.length > 0) {
				toast.error(`请为任务「${r.title}」选择负责人`);
				return;
			}
			const w = r.warnOverride.trim() !== "" ? Number.parseInt(r.warnOverride, 10) : null;
			const u = r.urgentOverride.trim() !== "" ? Number.parseInt(r.urgentOverride, 10) : null;
			if (w !== null && u !== null && u > w) {
				toast.error(`任务「${r.title}」红色预警天数不能大于黄色预警天数`);
				return;
			}
		}

		const payload: MultiTaskOutputItem[] = readyRows.map((r) => ({
			title: r.title.trim(),
			description: r.description.trim(),
			photo_ids: r.photos
				.filter((p) => p.status === "done" && p.mediaId)
				.map((p) => p.mediaId as string),
			assignee_id: mode === "admin" ? r.assigneeId || null : undefined,
			start_at: dateInputToISO(r.startDate),
			due_at: dateInputToISO(r.dueDate),
			warn_days_before:
				mode === "admin" && r.warnOverride.trim() !== ""
					? Number.parseInt(r.warnOverride, 10)
					: null,
			urgent_days_before:
				mode === "admin" && r.urgentOverride.trim() !== ""
					? Number.parseInt(r.urgentOverride, 10)
					: null,
		}));
		await onSubmit(payload);
	};

	const defDue = calcDueDateByDuration(defStart, defDuration);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={mode === "admin" ? "指派新任务" : "给自己添加任务"}
			width={660}
		>
			{/* 头部 */}
			<div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-5 pb-3">
				<div>
					<h2 className="font-display text-xl font-semibold">
						{mode === "admin"
							? "指派新任务（支持多任务连加）"
							: "给自己添加任务（支持多条）"}
					</h2>
					<p className="mt-1 text-xs text-muted">
						输入任务名按回车快速新增，粘贴多行自动拆条；支持「起始时间 +
						持续天数」自动计算截止日期。
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mist text-ink-2 hover:bg-mist-2"
				>
					<X className="size-4" />
				</button>
			</div>

			{/* 默认参数条 */}
			<div className="flex shrink-0 flex-wrap items-center gap-3 border-y border-[#e7ebf0] bg-paper px-6 py-2.5 text-xs">
				{mode === "admin" ? (
					<label className="flex items-center gap-1.5">
						<span className="font-medium text-ink-2">默认指派给</span>
						<select
							value={defAssignee}
							onChange={(e) => {
								const v = e.target.value;
								setDefAssignee(v);
								setRows((prev) =>
									prev.map((r) =>
										!r.title.trim() ? { ...r, assigneeId: v } : r,
									),
								);
							}}
							className="h-8 rounded-lg border border-[#dde2e9] bg-white px-2.5 font-semibold text-foreground outline-none focus:border-brand"
						>
							<option value="">暂不指派</option>
							{assignees.map((a) => (
								<option key={a.id} value={a.id}>
									{a.display_name}
								</option>
							))}
						</select>
					</label>
				) : (
					<span className="rounded-lg bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep">
						负责人：{memberDisplayName}（本人）
					</span>
				)}

				<label className="flex items-center gap-1.5">
					<span className="text-muted">默认起始</span>
					<input
						type="date"
						value={defStart}
						onChange={(e) => setDefStart(e.target.value)}
						className="num h-8 rounded-lg border border-[#dde2e9] bg-white px-2 outline-none focus:border-brand"
					/>
				</label>

				<label className="flex items-center gap-1.5">
					<span className="text-muted">持续</span>
					<input
						type="number"
						min={1}
						max={365}
						value={defDuration}
						onChange={(e) =>
							setDefDuration(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
						}
						className="num h-8 w-14 rounded-lg border border-[#dde2e9] bg-white px-2 text-center font-semibold outline-none focus:border-brand"
					/>
					<span className="text-muted">
						天 → 截止 <strong className="num text-foreground">{defDue}</strong>
					</span>
				</label>
			</div>

			{/* 快捷回车 / 多行粘贴输入条 */}
			<div className="flex shrink-0 items-center gap-2 px-6 py-3">
				<input
					type="text"
					value={quickInput}
					onChange={(e) => setQuickInput(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							addTitles([quickInput]);
						}
					}}
					onPaste={(e) => {
						const text = e.clipboardData.getData("text");
						const lines = text
							.replace(/\r\n/g, "\n")
							.split("\n")
							.map((l) => l.trim())
							.filter(Boolean);
						if (lines.length > 1) {
							e.preventDefault();
							addTitles(lines);
						}
					}}
					placeholder="输入任务标题按回车连加（或粘贴多行自动拆分为多条）…"
					className="h-9 flex-1 rounded-xl bg-paper-2 px-3.5 text-[13px] outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
				/>
				<button
					type="button"
					onClick={() => addTitles([quickInput])}
					className="h-9 shrink-0 rounded-xl bg-brand-soft px-3.5 text-xs font-semibold text-brand-deep hover:bg-[#dce7fb]"
				>
					+ 加入列表
				</button>
			</div>

			{/* 多任务草稿列表 */}
			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-6 pt-0 pb-5 space-y-2.5"
				aria-label="待创建任务列表"
			>
				{rows.map((row, idx) => {
					const isOpen = expandedKey === row.key;
					return (
						<div
							key={row.key}
							className={cn(
								"space-y-2.5 rounded-2xl border p-3 text-xs transition-colors",
								isOpen
									? "border-brand/40 bg-[#f8fbff]"
									: "border-[#e7ebf0] bg-white",
							)}
						>
							<div className="flex flex-wrap items-center gap-2">
								<span className="num flex size-5 shrink-0 items-center justify-center rounded-md bg-paper-2 font-bold text-muted">
									{idx + 1}
								</span>
								<input
									type="text"
									value={row.title}
									onChange={(e) => updateRow(row.key, { title: e.target.value })}
									placeholder="任务名称 *"
									className="h-8 min-w-[160px] flex-1 rounded-lg bg-paper-2 px-2.5 font-semibold text-foreground outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
								/>
								{mode === "admin" && (
									<select
										value={row.assigneeId}
										onChange={(e) =>
											updateRow(row.key, { assigneeId: e.target.value })
										}
										className="h-8 rounded-lg border border-[#e7ebf0] bg-paper px-2 text-foreground outline-none focus:border-brand"
									>
										<option value="">暂不指派</option>
										{assignees.map((a) => (
											<option key={a.id} value={a.id}>
												{a.name}
											</option>
										))}
									</select>
								)}
								<button
									type="button"
									onClick={() => setExpandedKey(isOpen ? null : row.key)}
									className={cn(
										"h-8 rounded-lg px-2.5 font-medium transition-colors",
										isOpen
											? "bg-brand text-white"
											: "bg-paper-2 text-ink-2 hover:bg-mist",
									)}
								>
									{isOpen
										? "收起说明"
										: `图文说明${row.photos.length ? ` (${row.photos.length}图)` : ""}`}
								</button>
								<button
									type="button"
									onClick={() =>
										setRows((prev) => prev.filter((x) => x.key !== row.key))
									}
									aria-label="删除此行"
									className="flex size-7 items-center justify-center rounded-lg text-st-rej-fg hover:bg-st-rej-soft"
								>
									<Trash2 className="size-3.5" />
								</button>
							</div>

							{/* 起始 + 持续天数 ⇄ 截止日期 联动 */}
							<div className="flex flex-wrap items-center gap-2 pl-7">
								<label className="flex items-center gap-1">
									<span className="text-muted">起始</span>
									<input
										type="date"
										value={row.startDate}
										onChange={(e) => {
											const s = e.target.value;
											updateRow(row.key, {
												startDate: s,
												dueDate: calcDueDateByDuration(s, row.durationDays),
											});
										}}
										className="num h-7 rounded-lg border border-[#e7ebf0] bg-paper px-2 outline-none focus:border-brand"
									/>
								</label>
								<label className="flex items-center gap-1">
									<span className="text-muted">持续</span>
									<input
										type="number"
										min={1}
										max={365}
										value={row.durationDays}
										onChange={(e) => {
											const dur = Math.max(
												1,
												Number.parseInt(e.target.value, 10) || 1,
											);
											updateRow(row.key, {
												durationDays: dur,
												dueDate: calcDueDateByDuration(row.startDate, dur),
											});
										}}
										className="num h-7 w-14 rounded-lg border border-[#e7ebf0] bg-paper px-1.5 text-center font-semibold outline-none focus:border-brand"
									/>
									<span className="text-muted">天 →</span>
								</label>
								<label className="flex items-center gap-1">
									<span className="text-muted">截止</span>
									<input
										type="date"
										value={row.dueDate}
										onChange={(e) => {
											const due = e.target.value;
											updateRow(row.key, {
												dueDate: due,
												durationDays: calcDurationDays(row.startDate, due),
											});
										}}
										className="num h-7 rounded-lg border border-[#e7ebf0] bg-paper px-2 font-semibold text-foreground outline-none focus:border-brand"
									/>
								</label>
							</div>

							{/* 展开：图文说明 + 管理员独立提醒 */}
							{isOpen && (
								<div className="space-y-2.5 border-t border-[#e7ebf0] pt-2.5 pl-7">
									<textarea
										rows={2}
										value={row.description}
										onChange={(e) =>
											updateRow(row.key, { description: e.target.value })
										}
										placeholder="填写任务文字说明、验收标准或注意事项…"
										className="w-full resize-none rounded-xl border border-[#dde2e9] bg-white p-2.5 text-xs outline-none focus:border-brand"
									/>
									<div>
										<div className="mb-1.5 text-muted">
											任务参考/说明图片（选填）
										</div>
										<MobilePhotoUploader
											uploadUrl={uploadUrl}
											value={row.photos}
											onChange={(photos) => updateRow(row.key, { photos })}
											maxCount={6}
											squareTiles
											disabled={submitting}
										/>
									</div>
									{mode === "admin" && (
										<div className="flex flex-wrap items-center gap-2 pt-1">
											<span className="text-muted">
												独立截止提醒（默认 {projectWarnDays}天黄 /{" "}
												{projectUrgentDays}天红）：
											</span>
											<input
												type="number"
												min={0}
												max={180}
												value={row.warnOverride}
												onChange={(e) =>
													updateRow(row.key, {
														warnOverride: e.target.value,
													})
												}
												placeholder="黄色天数"
												className="num h-7 w-20 rounded-lg border border-[#dde2e9] bg-white px-2 outline-none focus:border-brand"
											/>
											<input
												type="number"
												min={0}
												max={180}
												value={row.urgentOverride}
												onChange={(e) =>
													updateRow(row.key, {
														urgentOverride: e.target.value,
													})
												}
												placeholder="红色天数"
												className="num h-7 w-20 rounded-lg border border-[#dde2e9] bg-white px-2 outline-none focus:border-brand"
											/>
										</div>
									)}
								</div>
							)}
						</div>
					);
				})}

				<button
					type="button"
					onClick={() => setRows((prev) => [...prev, makeRow("")])}
					className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#c5d0de] text-xs font-medium text-muted hover:border-brand hover:text-brand"
				>
					<Plus className="size-3.5" />
					再添加一条任务
				</button>
			</ScrollArea>

			{/* 底部提交栏 */}
			<div className="flex shrink-0 items-center justify-between border-t border-[#e7ebf0] bg-[#f8fafc] px-6 py-3.5 text-xs">
				<span className="text-muted">
					共 <strong className="num text-foreground">{readyRows.length}</strong>{" "}
					条有效任务
				</span>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2 hover:bg-mist"
					>
						取消
					</button>
					<button
						type="button"
						disabled={readyRows.length === 0 || submitting || uploading}
						onClick={() => void handleSubmit()}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-45"
					>
						{submitting ? "正在创建…" : `一键创建 ${readyRows.length} 条任务`}
					</button>
				</div>
			</div>
		</Sheet>
	);
}
