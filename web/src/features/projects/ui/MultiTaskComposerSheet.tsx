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
import { CheckCircle2, Plus, Trash2, UserCheck, UserPlus, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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

export interface QuickAddUserPayload {
	display_name: string;
	phone: string;
	department: string;
	password: string;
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
	onQuickAddUser?: (payload: QuickAddUserPayload) => Promise<AssigneeDTO>;
	onSubmit: (items: MultiTaskOutputItem[]) => Promise<void>;
}

const CREATE_NEW_USER_VALUE = "__create_new_user__";

let rowSeq = 1;
const nextKey = () => `mt-${Date.now()}-${rowSeq++}`;

/**
 * 多任务快速添加抽屉（管理员指派新任务 & 普通用户给自己添加任务共用）：
 * - 管理员模式支持「批量指派给指定用户」（锁定单人，切换即同步全部待建任务）与「逐行指定负责人」两种模式；
 * - 支持在目标用户下拉框中直接选择「＋ 新增用户…」，原地创建用户并加入项目、自动回选，不丢失已写任务草稿；
 * - 支持回车连加、多行文本粘贴自动拆条、一键将默认排期应用到全部行；
 * - 移动端自适应单列/全宽触控排版。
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
	onQuickAddUser,
	onSubmit,
}: MultiTaskComposerSheetProps) {
	const todayISO = toISODate(new Date());
	const initialAssignee = defaultAssigneeId || assignees[0]?.id || "";

	// single_user: 批量指派给某位指定用户；per_task: 每行独立指定负责人
	const [assignMode, setAssignMode] = useState<"single_user" | "per_task">("single_user");
	const [defAssignee, setDefAssignee] = useState(initialAssignee);
	const [defStart, setDefStart] = useState(todayISO);
	const [defDuration, setDefDuration] = useState(5);
	const [quickInput, setQuickInput] = useState("");
	const [rows, setRows] = useState<DraftRow[]>([]);
	const [expandedKey, setExpandedKey] = useState<string | null>(null);

	// 指派任务时原地快捷新增用户
	const [localAssignees, setLocalAssignees] = useState<AssigneeDTO[]>([]);
	const [quickUserOpen, setQuickUserOpen] = useState(false);
	const [quickUserRowKey, setQuickUserRowKey] = useState<string | null>(null);
	const [quickUserName, setQuickUserName] = useState("");
	const [quickUserPhone, setQuickUserPhone] = useState("");
	const [quickUserDept, setQuickUserDept] = useState("");
	const [quickUserPwd, setQuickUserPwd] = useState("");
	const [quickUserBusy, setQuickUserBusy] = useState(false);

	const effectiveAssignees = useMemo(() => {
		const map = new Map<string, AssigneeDTO>();
		for (const a of assignees) map.set(a.id, a);
		for (const a of localAssignees) {
			if (!map.has(a.id)) map.set(a.id, a);
		}
		return Array.from(map.values());
	}, [assignees, localAssignees]);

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
		setAssignMode("single_user");
		setDefAssignee(aId);
		setDefStart(todayISO);
		setDefDuration(5);
		setQuickInput("");
		setRows([makeRow("", aId, todayISO, 5)]);
		setExpandedKey(null);
		setLocalAssignees([]);
		setQuickUserOpen(false);
		setQuickUserRowKey(null);
		setQuickUserName("");
		setQuickUserPhone("");
		setQuickUserDept("");
		setQuickUserPwd("");
	}, [open, defaultAssigneeId]);

	const openQuickAddUser = (targetRowKey: string | null) => {
		setQuickUserRowKey(targetRowKey);
		setQuickUserOpen(true);
	};

	const handleConfirmQuickAddUser = async () => {
		if (!onQuickAddUser) return;
		const name = quickUserName.trim();
		if (!name) {
			toast.error("请输入新用户姓名");
			return;
		}
		setQuickUserBusy(true);
		try {
			const created = await onQuickAddUser({
				display_name: name,
				phone: quickUserPhone.trim(),
				department: quickUserDept.trim(),
				password: quickUserPwd.trim(),
			});
			setLocalAssignees((prev) =>
				prev.some((x) => x.id === created.id) ? prev : [...prev, created],
			);
			if (quickUserRowKey) {
				setRows((prev) =>
					prev.map((r) =>
						r.key === quickUserRowKey ? { ...r, assigneeId: created.id } : r,
					),
				);
				if (!defAssignee) setDefAssignee(created.id);
			} else {
				setDefAssignee(created.id);
				if (assignMode === "single_user") {
					setRows((prev) => prev.map((r) => ({ ...r, assigneeId: created.id })));
				} else {
					setRows((prev) =>
						prev.map((r) => (!r.assigneeId ? { ...r, assigneeId: created.id } : r)),
					);
				}
			}
			setQuickUserOpen(false);
			setQuickUserRowKey(null);
			setQuickUserName("");
			setQuickUserPhone("");
			setQuickUserDept("");
			setQuickUserPwd("");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "新增用户失败");
		} finally {
			setQuickUserBusy(false);
		}
	};

	const addTitles = (titles: string[]) => {
		const clean = titles.map((t) => t.trim()).filter(Boolean);
		if (clean.length === 0) return;
		setRows((prev) => {
			const base = prev.length === 1 && !prev[0].title.trim() ? [] : prev;
			return [...base, ...clean.map((t) => makeRow(t))];
		});
		setQuickInput("");
		if (clean.length > 1) toast.success(`已自动拆分为 ${clean.length} 条任务`);
	};

	const updateRow = (key: string, patch: Partial<DraftRow>) => {
		setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
	};

	const applyDefaultScheduleToAll = () => {
		const due = calcDueDateByDuration(defStart, defDuration);
		setRows((prev) =>
			prev.map((r) => ({
				...r,
				startDate: defStart,
				durationDays: defDuration,
				dueDate: due,
			})),
		);
		toast.success("已将默认起止日期应用到全部待建任务");
	};

	const readyRows = rows.filter((r) => r.title.trim().length > 0);
	const uploading = rows.some((r) => r.photos.some((p) => p.status === "uploading"));
	const selectedAssigneeObj = effectiveAssignees.find((a) => a.id === defAssignee);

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
			const effectiveAssignee = assignMode === "single_user" ? defAssignee : r.assigneeId;
			if (mode === "admin" && !effectiveAssignee && effectiveAssignees.length > 0) {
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

		const payload: MultiTaskOutputItem[] = readyRows.map((r) => {
			const effectiveAssignee = assignMode === "single_user" ? defAssignee : r.assigneeId;
			return {
				title: r.title.trim(),
				description: r.description.trim(),
				photo_ids: r.photos
					.filter((p) => p.status === "done" && p.mediaId)
					.map((p) => p.mediaId as string),
				assignee_id: mode === "admin" ? effectiveAssignee || null : undefined,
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
			};
		});
		await onSubmit(payload);
	};

	const defDue = calcDueDateByDuration(defStart, defDuration);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={mode === "admin" ? "指派新任务" : "给自己添加任务"}
			width={680}
		>
			{/* 头部 */}
			<div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-white px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
				<div className="min-w-0">
					<h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
						{mode === "admin" ? "指派新任务" : "给自己添加任务"}
					</h2>
					<p className="mt-1 text-xs leading-relaxed text-muted">
						支持给指定用户一次批量指派多条任务；输入任务名按回车连加，或直接粘贴多行文本自动拆条。
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-muted hover:bg-paper-2 hover:text-foreground"
				>
					<X className="size-4" />
				</button>
			</div>

			{/* 管理员指派模式切换 + 默认参数条 */}
			<div className="shrink-0 space-y-2.5 border-b border-border bg-paper px-4 py-3 text-xs sm:px-6">
				{mode === "admin" ? (
					<div className="space-y-2">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="inline-flex rounded-lg border border-border bg-white p-0.5">
								<button
									type="button"
									onClick={() => {
										setAssignMode("single_user");
										setRows((prev) =>
											prev.map((r) => ({ ...r, assigneeId: defAssignee })),
										);
									}}
									className={cn(
										"inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors",
										assignMode === "single_user"
											? "bg-brand text-white"
											: "text-muted hover:text-foreground",
									)}
								>
									<UserCheck className="size-3.5" />
									批量指派给指定用户
								</button>
								<button
									type="button"
									onClick={() => setAssignMode("per_task")}
									className={cn(
										"inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors",
										assignMode === "per_task"
											? "bg-brand text-white"
											: "text-muted hover:text-foreground",
									)}
								>
									<Users className="size-3.5" />
									逐行指定负责人
								</button>
							</div>

							<div className="flex min-w-0 flex-wrap items-center gap-1.5">
								<label className="flex min-w-0 items-center gap-1.5">
									<span className="shrink-0 font-semibold text-ink-2">
										{assignMode === "single_user" ? "目标用户" : "默认负责人"}
									</span>
									<select
										aria-label="目标负责人"
										value={defAssignee}
										onChange={(e) => {
											const v = e.target.value;
											if (v === CREATE_NEW_USER_VALUE) {
												openQuickAddUser(null);
												return;
											}
											setDefAssignee(v);
											if (assignMode === "single_user") {
												setRows((prev) =>
													prev.map((r) => ({ ...r, assigneeId: v })),
												);
											} else {
												setRows((prev) =>
													prev.map((r) =>
														!r.title.trim()
															? { ...r, assigneeId: v }
															: r,
													),
												);
											}
										}}
										className="h-8 max-w-[210px] rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-foreground outline-none focus:border-brand"
									>
										<option value="">
											{effectiveAssignees.length === 0
												? "暂无项目成员（请选择新增）"
												: "暂不指派"}
										</option>
										{effectiveAssignees.map((a) => (
											<option key={a.id} value={a.id}>
												{a.display_name}
											</option>
										))}
										{onQuickAddUser && (
											<option value={CREATE_NEW_USER_VALUE}>
												＋ 新增用户…
											</option>
										)}
									</select>
								</label>
								{onQuickAddUser &&
									effectiveAssignees.length === 0 &&
									!quickUserOpen && (
										<button
											type="button"
											onClick={() => openQuickAddUser(null)}
											className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-brand-soft px-2.5 font-semibold whitespace-nowrap text-brand-deep hover:bg-indigo-100"
										>
											<UserPlus className="size-3.5" />
											新增用户
										</button>
									)}
							</div>
						</div>

						{/* 指派任务时内嵌新增用户表单（不打断已编写的任务列表） */}
						{quickUserOpen && onQuickAddUser && (
							<div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/55 p-3">
								<div className="flex items-center justify-between gap-2">
									<div className="flex items-center gap-1.5 font-semibold text-brand-deep">
										<UserPlus className="size-3.5" />
										<span>新增用户并加入当前项目</span>
									</div>
									<button
										type="button"
										onClick={() => {
											setQuickUserOpen(false);
											setQuickUserRowKey(null);
										}}
										className="rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-white hover:text-foreground"
									>
										收起
									</button>
								</div>
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
									<input
										type="text"
										value={quickUserName}
										onChange={(e) => setQuickUserName(e.target.value)}
										placeholder="用户姓名 *（同名请加后缀区分）"
										aria-label="新增用户姓名"
										className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
									/>
									<input
										type="text"
										value={quickUserPhone}
										onChange={(e) => setQuickUserPhone(e.target.value)}
										placeholder="手机号（选填，用于登录个人看板）"
										aria-label="新增用户手机号"
										className="num h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
									/>
									<input
										type="text"
										value={quickUserDept}
										onChange={(e) => setQuickUserDept(e.target.value)}
										placeholder="部门 / 岗位（选填）"
										aria-label="新增用户部门"
										className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
									/>
									<input
										type="password"
										value={quickUserPwd}
										onChange={(e) => setQuickUserPwd(e.target.value)}
										placeholder="初始密码（留空默认 123456）"
										aria-label="新增用户初始密码"
										className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-brand"
									/>
								</div>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="text-[11px] text-muted">
										若系统中已有同名普通用户，将自动复用并加入本项目。
									</span>
									<div className="flex items-center gap-1.5">
										<button
											type="button"
											onClick={() => {
												setQuickUserOpen(false);
												setQuickUserRowKey(null);
											}}
											className="h-7 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-ink-2 hover:bg-paper-2"
										>
											取消
										</button>
										<button
											type="button"
											disabled={quickUserBusy || !quickUserName.trim()}
											onClick={() => void handleConfirmQuickAddUser()}
											className="h-7 rounded-md bg-brand px-3 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
										>
											{quickUserBusy ? "保存中…" : "保存并选中"}
										</button>
									</div>
								</div>
							</div>
						)}
					</div>
				) : (
					<div className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-brand-soft px-2.5 py-1 font-semibold text-brand-deep">
						<CheckCircle2 className="size-3.5" />
						负责人：{memberDisplayName}（本人）
					</div>
				)}

				<div className="flex flex-wrap items-center gap-2 sm:gap-3">
					<label className="flex items-center gap-1.5">
						<span className="shrink-0 text-muted">默认起始</span>
						<input
							type="date"
							value={defStart}
							onChange={(e) => setDefStart(e.target.value)}
							className="num h-8 rounded-lg border border-slate-300 bg-white px-2 outline-none focus:border-brand"
						/>
					</label>

					<label className="flex items-center gap-1.5">
						<span className="shrink-0 text-muted">持续</span>
						<input
							type="number"
							min={1}
							max={365}
							value={defDuration}
							onChange={(e) =>
								setDefDuration(
									Math.max(1, Number.parseInt(e.target.value, 10) || 1),
								)
							}
							className="num h-8 w-14 rounded-lg border border-slate-300 bg-white px-2 text-center font-semibold outline-none focus:border-brand"
						/>
						<span className="whitespace-nowrap text-muted">
							天 → <strong className="num text-foreground">{defDue}</strong>
						</span>
					</label>

					<button
						type="button"
						onClick={applyDefaultScheduleToAll}
						className="ml-auto h-7 rounded-md border border-slate-300 bg-white px-2.5 font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
					>
						应用排期到全部
					</button>
				</div>
			</div>

			{/* 快捷回车 / 多行粘贴输入条 */}
			<div className="flex shrink-0 items-center gap-2 border-b border-border bg-white px-4 py-2.5 sm:px-6">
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
					placeholder="输入任务标题按回车连加，或粘贴多行自动拆条…"
					className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand focus:shadow-[inset_0_0_0_1px_var(--focus)] sm:text-[13px]"
				/>
				<button
					type="button"
					onClick={() => addTitles([quickInput])}
					className="h-9 shrink-0 rounded-lg border border-indigo-200 bg-brand-soft px-3 text-xs font-semibold whitespace-nowrap text-brand-deep hover:bg-indigo-100"
				>
					+ 加入
				</button>
			</div>

			{/* 多任务草稿列表 */}
			<ScrollArea
				className="flex-1 bg-background"
				fadeColor="var(--background)"
				viewportClassName="px-4 py-3 sm:px-6 space-y-2.5"
				aria-label="待创建任务列表"
			>
				{rows.map((row, idx) => {
					const isOpen = expandedKey === row.key;
					return (
						<div
							key={row.key}
							className={cn(
								"space-y-2.5 rounded-xl border p-3 text-xs transition-colors",
								isOpen
									? "border-brand/50 bg-indigo-50/25"
									: "border-border bg-white",
							)}
						>
							<div className="flex flex-wrap items-center gap-2">
								<span className="num flex size-5 shrink-0 items-center justify-center rounded bg-paper-2 font-bold text-muted">
									{idx + 1}
								</span>
								<input
									type="text"
									value={row.title}
									onChange={(e) => updateRow(row.key, { title: e.target.value })}
									placeholder="任务名称 *"
									className="h-8 min-w-[150px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-foreground outline-none focus:border-brand"
								/>
								{mode === "admin" && assignMode === "per_task" && (
									<select
										value={row.assigneeId}
										onChange={(e) => {
											if (e.target.value === CREATE_NEW_USER_VALUE) {
												openQuickAddUser(row.key);
												return;
											}
											updateRow(row.key, { assigneeId: e.target.value });
										}}
										className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-foreground outline-none focus:border-brand"
									>
										<option value="">暂不指派</option>
										{effectiveAssignees.map((a) => (
											<option key={a.id} value={a.id}>
												{a.name}
											</option>
										))}
										{onQuickAddUser && (
											<option value={CREATE_NEW_USER_VALUE}>
												＋ 新增用户…
											</option>
										)}
									</select>
								)}
								<div className="flex items-center gap-1.5">
									<button
										type="button"
										onClick={() => setExpandedKey(isOpen ? null : row.key)}
										className={cn(
											"h-8 rounded-lg px-2.5 font-medium whitespace-nowrap transition-colors",
											isOpen
												? "bg-brand text-white"
												: "border border-border bg-paper text-ink-2 hover:bg-paper-2",
										)}
									>
										{isOpen
											? "收起说明"
											: `说明${row.photos.length ? ` (${row.photos.length}图)` : ""}`}
									</button>
									<button
										type="button"
										onClick={() =>
											setRows((prev) => prev.filter((x) => x.key !== row.key))
										}
										aria-label="删除此行"
										className="flex size-8 items-center justify-center rounded-lg text-st-rej-fg hover:bg-st-rej-soft"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							</div>

							{/* 起始 + 持续天数 ⇄ 截止日期 联动 */}
							<div className="flex flex-wrap items-center gap-2 sm:pl-7">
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
										className="num h-7 rounded-md border border-slate-300 bg-white px-2 outline-none focus:border-brand"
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
										className="num h-7 w-13 rounded-md border border-slate-300 bg-white px-1.5 text-center font-semibold outline-none focus:border-brand"
									/>
									<span className="text-muted">天</span>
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
										className="num h-7 rounded-md border border-slate-300 bg-white px-2 font-semibold text-foreground outline-none focus:border-brand"
									/>
								</label>
							</div>

							{/* 展开：图文说明 + 管理员独立提醒 */}
							{isOpen && (
								<div className="space-y-2.5 border-t border-border pt-2.5 sm:pl-7">
									<textarea
										rows={2}
										value={row.description}
										onChange={(e) =>
											updateRow(row.key, { description: e.target.value })
										}
										placeholder="填写任务文字说明、验收标准或注意事项…"
										className="w-full resize-none rounded-lg border border-slate-300 bg-white p-2.5 text-xs outline-none focus:border-brand"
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
												独立预警（默认 {projectWarnDays}天黄 /{" "}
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
												className="num h-7 w-20 rounded-md border border-slate-300 bg-white px-2 outline-none focus:border-brand"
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
												className="num h-7 w-20 rounded-md border border-slate-300 bg-white px-2 outline-none focus:border-brand"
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
					className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white text-xs font-medium text-muted hover:border-brand hover:text-brand"
				>
					<Plus className="size-3.5" />
					再添加一条任务
				</button>
			</ScrollArea>

			{/* 底部提交栏 */}
			<div className="safe-bottom flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-white px-4 py-3 text-xs sm:px-6">
				<div className="text-muted">
					共 <strong className="num text-foreground">{readyRows.length}</strong>{" "}
					条有效任务
					{mode === "admin" && assignMode === "single_user" && (
						<span className="ml-1.5 text-brand-deep">
							· 全部指派给「{selectedAssigneeObj?.name || "未指派"}」
						</span>
					)}
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium whitespace-nowrap text-ink-2 hover:bg-paper-2"
					>
						取消
					</button>
					<button
						type="button"
						disabled={readyRows.length === 0 || submitting || uploading}
						onClick={() => void handleSubmit()}
						className="h-9 rounded-lg bg-brand px-4 font-semibold whitespace-nowrap text-white hover:bg-brand-deep disabled:opacity-45"
					>
						{submitting ? "正在创建…" : `一键指派 ${readyRows.length} 条任务`}
					</button>
				</div>
			</div>
		</Sheet>
	);
}
