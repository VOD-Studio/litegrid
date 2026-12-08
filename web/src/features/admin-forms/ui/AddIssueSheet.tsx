import type { AssigneeDTO } from "@entities/form/model/types";
import { cn } from "@shared/lib/cn";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Sheet } from "@shared/ui/Sheet";
import { Tip } from "@shared/ui/Tip";
import { Check, ChevronDown, ImagePlus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { toast } from "sonner";
import { type BatchIssueDraftPayload, useCreateIssuesBatch } from "../api/forms-api";

/** 一条问题发给谁：所有责任人 / 指定的几个人 / 先不指派（进待认领） */
export type IssueTarget =
	| { kind: "all" }
	| { kind: "unassigned" }
	| { kind: "some"; ids: string[] };

interface Draft {
	key: string;
	title: string;
	description: string;
	photos: UploadedPhotoItem[];
	target: IssueTarget;
}

let seq = 0;
const newKey = () => `d${Date.now()}-${seq++}`;

/** 这条问题会生成几份（每位收到的人各一份；待认领算一份） */
export function copiesOf(target: IssueTarget, assigneeCount: number) {
	if (target.kind === "all") return assigneeCount;
	if (target.kind === "unassigned") return 1;
	return target.ids.length;
}

function targetLabel(target: IssueTarget, assignees: AssigneeDTO[]) {
	if (target.kind === "all") return "所有责任人";
	if (target.kind === "unassigned") return "先不指派";
	const names = assignees.filter((a) => target.ids.includes(a.id)).map((a) => a.name);
	if (!names.length) return "选择责任人";
	return names.length === 1 ? names[0] : `${names[0]} 等 ${names.length} 人`;
}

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
				<h2 className="flex-1 font-serif text-[23px] font-medium">添加问题</h2>
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="flex size-[34px] items-center justify-center rounded-full bg-oat text-ink-2 hover:bg-oat-2"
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

			<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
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
									className="relative flex size-[46px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-ivory-2 text-[#9c9a92] transition-colors hover:bg-clay-soft hover:text-clay-strong"
								>
									{done[0] ? (
										<>
											<img
												src={done[0].thumbUrl}
												alt=""
												className="size-full object-cover"
											/>
											{done.length > 1 && (
												<span className="num absolute right-[3px] bottom-[3px] flex h-4 min-w-4 items-center justify-center rounded-lg bg-[rgba(20,20,19,0.62)] px-1 text-[10.5px] text-white">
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
										className="mt-0.5 h-6 w-full bg-transparent text-[15px] outline-none placeholder:text-[#b0aea5]"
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
												className="mt-2.5 block w-full resize-none rounded-[10px] bg-ivory px-3 py-2 text-[13.5px] leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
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
										className="flex size-[30px] items-center justify-center rounded-lg text-muted hover:bg-oat hover:text-foreground"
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
						className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#9c9a92]"
					/>
					<button
						type="button"
						onClick={() => {
							const [row] = addLines([input.trim()]);
							setExpanded(row.key);
						}}
						className="inline-flex h-[34px] items-center gap-1.5 rounded-[9px] bg-ivory-2 px-3 text-[13px] font-medium text-ink-2 hover:bg-oat"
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
			</div>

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
					className="h-9 rounded-[10px] px-4 font-medium text-ink-2 hover:bg-oat"
				>
					取消
				</button>
				<button
					type="button"
					onClick={() => void submit()}
					disabled={batch.isPending || !ready.length || missingTarget || uploading}
					className="h-[42px] w-[140px] rounded-[10px] bg-clay-strong font-medium text-white transition-colors hover:bg-clay-deep disabled:bg-oat-2 disabled:text-[#9c9a92]"
				>
					{batch.isPending
						? "正在添加…"
						: `添加${ready.length ? ` ${ready.length} 个问题` : ""}`}
				</button>
			</div>
		</Sheet>
	);
}

function TargetPicker({
	value,
	onChange,
	assignees,
	label,
	fixedWidth = false,
}: {
	value: IssueTarget;
	onChange: (t: IssueTarget) => void;
	assignees: AssigneeDTO[];
	label: string;
	fixedWidth?: boolean;
}) {
	const [q, setQ] = useState("");
	const ids = value.kind === "some" ? value.ids : [];
	const list = assignees.filter((a) => !q.trim() || `${a.name}${a.label}`.includes(q.trim()));
	const radio = (on: boolean) =>
		cn(
			"ml-auto size-4 shrink-0 rounded-full transition-shadow",
			on
				? "shadow-[inset_0_0_0_5px_var(--color-clay-strong)]"
				: "shadow-[inset_0_0_0_1.5px_#c2c0b6]",
		);
	const row =
		"flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px] text-ink-2 hover:bg-ivory-2";
	return (
		<DialogTrigger>
			<AriaButton
				aria-label={label}
				className={cn(
					"inline-flex h-[30px] items-center justify-between gap-1.5 rounded-full bg-ivory-2 pr-2 pl-2.5 text-[13px] font-medium whitespace-nowrap outline-none transition-colors hover:bg-oat data-[pressed]:bg-white data-[pressed]:shadow-[inset_0_0_0_1.5px_var(--focus)]",
					value.kind === "unassigned" ? "text-muted" : "text-ink-2",
					fixedWidth ? "w-[150px]" : "max-w-[200px]",
				)}
			>
				<span className="truncate">{targetLabel(value, assignees)}</span>
				<ChevronDown className="size-3 shrink-0" />
			</AriaButton>
			<Popover placement="bottom end" offset={6} className="lg-popover w-[280px]">
				<Dialog aria-label={label} className="outline-none">
					{({ close }) => (
						<>
							<input
								value={q}
								onChange={(e) => setQ(e.target.value)}
								placeholder="搜索姓名"
								aria-label="搜索姓名"
								className="mb-1 h-9 w-full rounded-[9px] bg-ivory-2 px-2.5 text-[13.5px] outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
							/>
							<button
								type="button"
								className={row}
								onClick={() => {
									onChange({ kind: "all" });
									close();
								}}
							>
								所有责任人
								<span className="num text-[12.5px] text-muted">
									{assignees.length} 人
								</span>
								<span className={radio(value.kind === "all")} />
							</button>
							<button
								type="button"
								className={row}
								onClick={() => {
									onChange({ kind: "unassigned" });
									close();
								}}
							>
								先不指派，进待认领
								<span className={radio(value.kind === "unassigned")} />
							</button>
							<div className="mx-1.5 my-1 h-px bg-oat" />
							<div className="max-h-[220px] overflow-y-auto">
								{list.map((a) => {
									const on = ids.includes(a.id);
									return (
										<button
											key={a.id}
											type="button"
											className={row}
											aria-pressed={on}
											onClick={() =>
												onChange({
													kind: "some",
													ids: on
														? ids.filter((x) => x !== a.id)
														: [...ids, a.id],
												})
											}
										>
											<span className="font-num flex size-6 shrink-0 items-center justify-center rounded-full bg-oat text-[11px] font-semibold">
												{a.name.slice(0, 1)}
											</span>
											{a.name}
											<span className="truncate text-xs text-muted">
												{a.label}
											</span>
											<span
												className={cn(
													"ml-auto flex size-[18px] shrink-0 items-center justify-center rounded-md text-white",
													on
														? "bg-clay-strong"
														: "shadow-[inset_0_0_0_1.5px_#c2c0b6]",
												)}
											>
												{on && (
													<Check className="size-3" strokeWidth={3.5} />
												)}
											</span>
										</button>
									);
								})}
								{list.length === 0 && (
									<div className="px-2 py-3 text-[13px] text-muted">
										{assignees.length
											? "没有匹配的人"
											: "还没有责任人，先在「责任人」里添加"}
									</div>
								)}
							</div>
						</>
					)}
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}
