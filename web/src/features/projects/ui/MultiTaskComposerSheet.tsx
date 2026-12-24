import type { AdminDTO } from "@entities/admin/model/types";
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
import {
	Check,
	CheckCircle2,
	ChevronDown,
	Plus,
	Search,
	Trash2,
	UserCheck,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

export interface MultiTaskOutputItem {
	title: string;
	description: string;
	photo_ids: string[];
	assignee_id?: string | null;
	/** 选中「用户管理」中尚未加入当前工作的系统用户时传 user_id，后端自动加入并绑定 */
	assignee_user_id?: string | null;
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

interface TargetUserOption {
	value: string;
	kind: "assignee" | "user";
	id: string;
	name: string;
	department: string;
	phone: string;
	displayName: string;
	inWork: boolean;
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
	/** 当前管理员账号下「用户管理」中的全部普通用户（支持直接搜索并指派，后端自动加入本工作） */
	systemUsers?: AdminDTO[];
	defaultAssigneeId?: string;
	/** 预设选中的系统用户 ID（来自「人员列表」详情看板时直接锁定目标人员） */
	defaultUserId?: string;
	memberDisplayName?: string;
	projectWarnDays?: number;
	projectUrgentDays?: number;
	submitting?: boolean;
	onQuickAddUser?: (payload: QuickAddUserPayload) => Promise<AssigneeDTO>;
	onSubmit: (items: MultiTaskOutputItem[]) => Promise<void>;
}

const USER_PREFIX = "user:";

let rowSeq = 1;
const nextKey = () => `mt-${Date.now()}-${rowSeq++}`;

/**
 * 多任务快速添加抽屉（管理员指派新任务 & 普通用户给自己添加任务共用）：
 * - 管理员模式目标用户支持下拉选择、实时搜索（覆盖本工作成员及「用户管理」全部用户）与内嵌新增用户；
 * - 支持「批量指派给指定用户」与「逐行指定负责人」两种模式；
 * - 支持回车连加、多行文本粘贴自动拆条、一键将默认排期应用到全部行；
 * - 移动端自适应单列/全宽触控排版。
 */
export function MultiTaskComposerSheet({
	open,
	onClose,
	mode,
	uploadUrl,
	assignees = [],
	systemUsers = [],
	defaultAssigneeId,
	defaultUserId,
	memberDisplayName = "本人",
	projectWarnDays = 5,
	projectUrgentDays = 2,
	submitting = false,
	onQuickAddUser,
	onSubmit,
}: MultiTaskComposerSheetProps) {
	const todayISO = toISODate(new Date());
	const initialAssignee =
		defaultAssigneeId ||
		(defaultUserId ? `${USER_PREFIX}${defaultUserId}` : assignees[0]?.id || "");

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

	// 合并当前工作成员 + 「用户管理」中全部未禁用普通用户（按 user_id / 姓名自动去重）
	const targetOptions = useMemo<TargetUserOption[]>(() => {
		const userById = new Map<string, AdminDTO>();
		const userByName = new Map<string, AdminDTO>();
		for (const u of systemUsers) {
			userById.set(u.id, u);
			const key = u.display_name.trim();
			if (key && !userByName.has(key)) userByName.set(key, u);
		}

		const coveredUserIds = new Set<string>();
		const coveredNames = new Set<string>();
		const list: TargetUserOption[] = [];

		for (const a of effectiveAssignees) {
			const matchedUser =
				(a.user_id ? userById.get(a.user_id) : undefined) ?? userByName.get(a.name.trim());
			if (a.user_id) coveredUserIds.add(a.user_id);
			if (matchedUser) coveredUserIds.add(matchedUser.id);
			coveredNames.add(a.name.trim());
			list.push({
				value: a.id,
				kind: "assignee",
				id: a.id,
				name: a.name,
				department: a.label || matchedUser?.department || "",
				phone: a.phone || matchedUser?.phone || "",
				displayName: a.display_name,
				inWork: true,
			});
		}

		for (const u of systemUsers) {
			if (u.disabled) continue;
			const trimmedName = u.display_name.trim();
			if (coveredUserIds.has(u.id) || (trimmedName && coveredNames.has(trimmedName))) {
				continue;
			}
			const dept = (u.department ?? "").trim();
			list.push({
				value: `${USER_PREFIX}${u.id}`,
				kind: "user",
				id: u.id,
				name: u.display_name,
				department: dept,
				phone: (u.phone ?? "").trim(),
				displayName: dept ? `${u.display_name}（${dept}）` : u.display_name,
				inWork: false,
			});
		}

		return list;
	}, [effectiveAssignees, systemUsers]);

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
		const aId =
			defaultAssigneeId ||
			(defaultUserId ? `${USER_PREFIX}${defaultUserId}` : assignees[0]?.id || "");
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
	}, [open, defaultAssigneeId, defaultUserId]);

	const openQuickAddUser = (targetRowKey: string | null, presetName = "") => {
		setQuickUserRowKey(targetRowKey);
		if (presetName.trim()) {
			setQuickUserName(presetName.trim());
		}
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
	const selectedTargetObj = targetOptions.find((o) => o.value === defAssignee);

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
			const w = r.warnOverride.trim() !== "" ? Number.parseInt(r.warnOverride, 10) : null;
			const u = r.urgentOverride.trim() !== "" ? Number.parseInt(r.urgentOverride, 10) : null;
			if (w !== null && u !== null && u > w) {
				toast.error(`任务「${r.title}」红色预警天数不能大于黄色预警天数`);
				return;
			}
		}

		const payload: MultiTaskOutputItem[] = readyRows.map((r) => {
			const effectiveTarget = assignMode === "single_user" ? defAssignee : r.assigneeId;
			const isSystemUser = effectiveTarget.startsWith(USER_PREFIX);
			return {
				title: r.title.trim(),
				description: r.description.trim(),
				photo_ids: r.photos
					.filter((p) => p.status === "done" && p.mediaId)
					.map((p) => p.mediaId as string),
				assignee_id:
					mode === "admin" ? (isSystemUser ? null : effectiveTarget || null) : undefined,
				assignee_user_id:
					mode === "admin" && isSystemUser
						? effectiveTarget.slice(USER_PREFIX.length)
						: null,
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
						支持搜索或下拉选择用户管理中的全部用户批量指派，也可随时原地新增用户；回车连加或粘贴多行自动拆条。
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
								<span className="shrink-0 font-semibold text-ink-2">
									{assignMode === "single_user" ? "目标用户" : "默认负责人"}
								</span>
								<TargetUserCombobox
									ariaLabel="目标负责人"
									value={defAssignee}
									options={targetOptions}
									onChange={(v) => {
										setDefAssignee(v);
										if (assignMode === "single_user") {
											setRows((prev) =>
												prev.map((r) => ({ ...r, assigneeId: v })),
											);
										} else {
											setRows((prev) =>
												prev.map((r) =>
													!r.title.trim() ? { ...r, assigneeId: v } : r,
												),
											);
										}
									}}
									onCreateNew={
										onQuickAddUser
											? (preset) => openQuickAddUser(null, preset)
											: undefined
									}
								/>
								{onQuickAddUser && !quickUserOpen && (
									<button
										type="button"
										onClick={() => openQuickAddUser(null)}
										title="新增用户并加入当前工作"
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
										<span>新增用户并加入当前工作</span>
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
										若系统中已有同名普通用户，将自动复用并加入本工作。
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
									<TargetUserCombobox
										ariaLabel={`第 ${idx + 1} 条任务负责人`}
										value={row.assigneeId}
										options={targetOptions}
										compact
										onChange={(v) => updateRow(row.key, { assigneeId: v })}
										onCreateNew={
											onQuickAddUser
												? (preset) => openQuickAddUser(row.key, preset)
												: undefined
										}
									/>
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
							· 全部指派给「{selectedTargetObj?.name || "暂不指派"}」
							{selectedTargetObj && !selectedTargetObj.inWork
								? "（自动加入本工作）"
								: ""}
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

/**
 * 可搜索的目标用户下拉组合选择器：
 * - 支持下拉选择全部用户（本工作成员 + 用户管理中的全部普通用户）；
 * - 支持按姓名、部门、手机号实时搜索；
 * - 底部常驻「＋ 新增用户」入口（输入搜索词未命中时自动带入姓名预填）。
 */
function TargetUserCombobox({
	ariaLabel,
	value,
	options,
	compact = false,
	onChange,
	onCreateNew,
}: {
	ariaLabel: string;
	value: string;
	options: TargetUserOption[];
	compact?: boolean;
	onChange: (value: string) => void;
	onCreateNew?: (presetName: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const rootRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);

	const selected = useMemo(
		() => options.find((o) => o.value === value) ?? null,
		[options, value],
	);

	const filtered = useMemo(() => {
		const kw = query.trim().toLowerCase();
		if (!kw) return options;
		return options.filter((o) =>
			[o.name, o.department, o.phone, o.displayName].some((s) =>
				s.toLowerCase().includes(kw),
			),
		);
	}, [options, query]);

	useEffect(() => {
		if (!open) {
			setQuery("");
			return;
		}
		const t = setTimeout(() => searchRef.current?.focus(), 0);
		const onMouseDown = (e: MouseEvent) => {
			if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
				setOpen(false);
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onMouseDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			clearTimeout(t);
			document.removeEventListener("mousedown", onMouseDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);

	const showUnassigned = !query.trim() || "暂不指派".includes(query.trim());

	return (
		<div ref={rootRef} className="relative">
			<button
				type="button"
				aria-label={ariaLabel}
				aria-expanded={open}
				aria-haspopup="listbox"
				onClick={() => setOpen((v) => !v)}
				className={cn(
					"inline-flex h-8 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-2.5 text-left text-xs font-semibold text-foreground transition hover:border-slate-400 focus:border-brand focus:outline-none",
					compact ? "w-36" : "min-w-[168px] max-w-[220px]",
				)}
			>
				<span className="truncate">
					{selected
						? compact
							? selected.name
							: selected.displayName
						: options.length === 0
							? "暂无用户（可新增）"
							: "暂不指派"}
				</span>
				<ChevronDown
					className={cn(
						"size-3.5 shrink-0 text-muted transition-transform",
						open && "rotate-180",
					)}
				/>
			</button>

			{open && (
				<div
					role="listbox"
					aria-label={`${ariaLabel}选项`}
					className="absolute right-0 z-50 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
				>
					<div className="border-b border-border p-2">
						<label className="relative block">
							<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
							<input
								ref={searchRef}
								type="text"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder="搜索姓名、部门或手机号…"
								aria-label="搜索目标用户"
								className="h-8 w-full rounded-lg border border-slate-300 bg-paper pr-7 pl-8 text-xs text-foreground outline-none focus:border-brand focus:bg-white"
							/>
							{query && (
								<button
									type="button"
									aria-label="清空搜索"
									onClick={() => setQuery("")}
									className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted hover:bg-slate-200 hover:text-foreground"
								>
									<X className="size-3" />
								</button>
							)}
						</label>
					</div>

					<div className="max-h-56 overflow-y-auto p-1">
						{showUnassigned && (
							<button
								type="button"
								role="option"
								aria-selected={value === ""}
								onClick={() => {
									onChange("");
									setOpen(false);
								}}
								className={cn(
									"flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
									value === ""
										? "bg-brand-soft font-semibold text-brand-deep"
										: "text-muted hover:bg-paper hover:text-foreground",
								)}
							>
								<span>暂不指派</span>
								{value === "" && <Check className="size-3.5 shrink-0 text-brand" />}
							</button>
						)}

						{filtered.map((opt) => {
							const active = opt.value === value;
							return (
								<button
									key={opt.value}
									type="button"
									role="option"
									aria-selected={active}
									onClick={() => {
										onChange(opt.value);
										setOpen(false);
									}}
									className={cn(
										"flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
										active
											? "bg-brand-soft text-brand-deep"
											: "text-foreground hover:bg-paper",
									)}
								>
									<span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-bold text-slate-700">
										{opt.name.slice(0, 1)}
									</span>
									<div className="min-w-0 flex-1 leading-tight">
										<div className="truncate font-semibold">{opt.name}</div>
										{(opt.department || opt.phone) && (
											<div className="truncate text-[10.5px] text-muted">
												{opt.department}
												{opt.department && opt.phone ? " · " : ""}
												{opt.phone}
											</div>
										)}
									</div>
									<span
										className={cn(
											"shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
											opt.inWork
												? "bg-emerald-50 text-emerald-700"
												: "bg-indigo-50 text-indigo-700",
										)}
									>
										{opt.inWork ? "本工作" : "用户库"}
									</span>
									{active && <Check className="size-3.5 shrink-0 text-brand" />}
								</button>
							);
						})}

						{filtered.length === 0 && (
							<div className="px-3 py-4 text-center text-[11px] text-muted">
								{query.trim()
									? `未找到匹配「${query.trim()}」的用户`
									: "暂无可选用户"}
							</div>
						)}
					</div>

					{onCreateNew && (
						<div className="border-t border-border bg-paper p-1.5">
							<button
								type="button"
								onClick={() => {
									const preset = query.trim();
									setOpen(false);
									onCreateNew(preset);
								}}
								className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-soft px-2.5 text-xs font-semibold text-brand-deep transition hover:bg-indigo-100"
							>
								<UserPlus className="size-3.5" />
								<span>
									{query.trim() ? `新增用户「${query.trim()}」` : "＋ 新增用户…"}
								</span>
							</button>
						</div>
					)}
				</div>
			)}
		</div>
	);
}
