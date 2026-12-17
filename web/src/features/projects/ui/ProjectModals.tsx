import type { AssigneeDTO, FormDTO, IssueDTO } from "@entities/form/model/types";
import {
	calcDueDateByDuration,
	calcDurationDays,
	dateInputToISO,
	extractISODate,
	parseTaskImportLines,
	toISODate,
} from "@entities/project/model/deadline";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { Sheet } from "@shared/ui/Sheet";
import { Copy, Download, FileInput, Lock, RefreshCw, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { ProjectCreatePayload, ProjectUpdatePayload } from "../api/projects-api";

/* ===================== 1. 新建 / 编辑项目弹窗 ===================== */

export function ProjectFormModal({
	open,
	onClose,
	editing,
	submitting,
	onSubmit,
}: {
	open: boolean;
	onClose: () => void;
	editing?: FormDTO | null;
	submitting?: boolean;
	onSubmit: (payload: ProjectCreatePayload & ProjectUpdatePayload) => Promise<void>;
}) {
	const today = toISODate(new Date());
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [startDate, setStartDate] = useState(today);
	const [endDate, setEndDate] = useState(calcDueDateByDuration(today, 14));
	const [warnDays, setWarnDays] = useState(5);
	const [urgentDays, setUrgentDays] = useState(2);
	const [allowSelfJoin, setAllowSelfJoin] = useState(true);
	const [requirePin, setRequirePin] = useState(false);
	const [passcode, setPasscode] = useState("");
	const [touchPasscode, setTouchPasscode] = useState(false);

	useEffect(() => {
		if (!open) return;
		if (editing) {
			setTitle(editing.title);
			setDescription(editing.description);
			setStartDate(extractISODate(editing.start_date) || today);
			setEndDate(extractISODate(editing.end_date) || calcDueDateByDuration(today, 14));
			setWarnDays(editing.warn_days_before ?? 5);
			setUrgentDays(editing.urgent_days_before ?? 2);
			setAllowSelfJoin(editing.allow_self_join ?? true);
			setRequirePin(editing.require_member_pin ?? false);
			setPasscode("");
			setTouchPasscode(false);
		} else {
			setTitle("");
			setDescription("");
			setStartDate(today);
			setEndDate(calcDueDateByDuration(today, 14));
			setWarnDays(5);
			setUrgentDays(2);
			setAllowSelfJoin(true);
			setRequirePin(false);
			setPasscode("");
			setTouchPasscode(true);
		}
	}, [open, editing, today]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (!title.trim()) return toast.error("请输入项目名称");
		if (endDate < startDate) return toast.error("项目结束日期不能早于开始日期");
		if (urgentDays > warnDays) return toast.error("红色预警天数不能大于黄色预警天数");
		const payload: ProjectCreatePayload & ProjectUpdatePayload = {
			title: title.trim(),
			description: description.trim(),
			start_date: dateInputToISO(startDate),
			end_date: dateInputToISO(endDate),
			warn_days_before: warnDays,
			urgent_days_before: urgentDays,
			allow_self_join: allowSelfJoin,
			require_member_pin: requirePin,
		};
		if (!editing || touchPasscode) {
			payload.passcode = passcode.trim();
		}
		await onSubmit(payload);
	};

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={editing ? "项目设置" : "新建大项目"}
			side="center"
			width={500}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">
					{editing ? "项目设置与截止提醒规则" : "新建大项目"}
				</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted hover:bg-mist"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-6 text-xs">
				<label className="block space-y-1">
					<span className="font-semibold">项目名称 *</span>
					<input
						type="text"
						required
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						placeholder="例如：智慧园区二期弱电与门禁改造"
						className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">项目简介</span>
					<textarea
						rows={2}
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						placeholder="简述项目范围与交付目标"
						className="w-full resize-none rounded-xl bg-paper-2 p-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<div className="grid grid-cols-2 gap-3">
					<label className="block space-y-1">
						<span className="font-semibold">开始日期</span>
						<input
							type="date"
							value={startDate}
							onChange={(e) => setStartDate(e.target.value)}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">计划结束</span>
						<input
							type="date"
							value={endDate}
							onChange={(e) => setEndDate(e.target.value)}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
				</div>
				<div className="space-y-2 rounded-xl bg-paper p-3.5">
					<div className="font-semibold text-foreground">
						默认截止提醒规则（可在单任务覆写）
					</div>
					<div className="grid grid-cols-2 gap-3">
						<label className="block space-y-1">
							<span className="font-medium text-st-part-fg">
								黄色预警（提前天数）
							</span>
							<input
								type="number"
								min={0}
								max={180}
								value={warnDays}
								onChange={(e) =>
									setWarnDays(
										Math.max(0, Number.parseInt(e.target.value, 10) || 0),
									)
								}
								className="num h-9 w-full rounded-xl border border-[#dde2e9] bg-white px-3 font-bold"
							/>
						</label>
						<label className="block space-y-1">
							<span className="font-medium text-st-rej-fg">红色预警（提前天数）</span>
							<input
								type="number"
								min={0}
								max={180}
								value={urgentDays}
								onChange={(e) =>
									setUrgentDays(
										Math.max(0, Number.parseInt(e.target.value, 10) || 0),
									)
								}
								className="num h-9 w-full rounded-xl border border-[#dde2e9] bg-white px-3 font-bold"
							/>
						</label>
					</div>
				</div>
				<label className="block space-y-1">
					<span className="font-semibold">
						免登录访问口令（4–16 位，留空则免口令
						{editing?.has_passcode ? "；当前已设口令" : ""}）
					</span>
					<input
						type="text"
						value={passcode}
						onChange={(e) => {
							setPasscode(e.target.value);
							setTouchPasscode(true);
						}}
						placeholder={
							editing?.has_passcode
								? "留空保持原口令，输入新口令或点清空"
								: "例如：2026"
						}
						className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<div className="space-y-2 pt-1">
					<label className="flex cursor-pointer items-center justify-between">
						<span className="text-ink-2">允许新成员通过二维码/链接自主加入任务组</span>
						<input
							type="checkbox"
							checked={allowSelfJoin}
							onChange={(e) => setAllowSelfJoin(e.target.checked)}
							className="accent-brand"
						/>
					</label>
					<label className="flex cursor-pointer items-center justify-between">
						<span className="text-ink-2">
							开启防误点轻校验（认领/提交需核验 PIN 或手机尾号）
						</span>
						<input
							type="checkbox"
							checked={requirePin}
							onChange={(e) => setRequirePin(e.target.checked)}
							className="accent-brand"
						/>
					</label>
				</div>
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "保存中…" : "保存"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

/* ===================== 2. 批量设置起止时间弹窗（起始 + 持续天数 ⇄ 截止日期） ===================== */

export function BatchScheduleModal({
	open,
	onClose,
	count,
	submitting,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	count: number;
	submitting?: boolean;
	onConfirm: (startISO: string, dueISO: string) => Promise<void>;
}) {
	const today = toISODate(new Date());
	const [startDate, setStartDate] = useState(today);
	const [duration, setDuration] = useState(5);
	const [dueDate, setDueDate] = useState(calcDueDateByDuration(today, 5));

	useEffect(() => {
		if (!open) return;
		setStartDate(today);
		setDuration(5);
		setDueDate(calcDueDateByDuration(today, 5));
	}, [open, today]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (dueDate < startDate) return toast.error("截止时间不能早于起始时间");
		await onConfirm(startDate, dueDate);
	};

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="批量设置起止时间"
			side="center"
			width={440}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">批量设置任务起止时间</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6 text-xs">
				<div className="rounded-xl bg-brand-soft px-3.5 py-2.5 font-medium text-brand-deep">
					将统一更新已选中的 <strong className="num">{count}</strong>{" "}
					个任务的计划起止时间。
				</div>
				<div className="grid grid-cols-2 gap-3">
					<label className="block space-y-1">
						<span className="font-semibold">起始时间 *</span>
						<input
							type="date"
							required
							value={startDate}
							onChange={(e) => {
								const s = e.target.value;
								setStartDate(s);
								setDueDate(calcDueDateByDuration(s, duration));
							}}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">持续天数（自动算截止）</span>
						<div className="flex items-center gap-1.5">
							<input
								type="number"
								min={1}
								max={365}
								value={duration}
								onChange={(e) => {
									const d = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
									setDuration(d);
									setDueDate(calcDueDateByDuration(startDate, d));
								}}
								className="num h-9 w-full rounded-xl bg-paper-2 px-3 font-bold outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
							/>
							<span className="shrink-0 text-muted">天</span>
						</div>
					</label>
				</div>
				<label className="block space-y-1">
					<span className="font-semibold">自动计算截止时间（也可直接手选）*</span>
					<input
						type="date"
						required
						value={dueDate}
						onChange={(e) => {
							setDueDate(e.target.value);
							setDuration(calcDurationDays(startDate, e.target.value));
						}}
						className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 font-semibold outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "应用中…" : `应用到 ${count} 个任务`}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

/* ===================== 3. 批量导入任务弹窗（多行文本 + .xlsx 模板/上传） ===================== */

export function BatchImportTasksModal({
	open,
	onClose,
	assignees,
	submitting,
	onImportText,
	onImportXlsx,
}: {
	open: boolean;
	onClose: () => void;
	assignees: AssigneeDTO[];
	submitting?: boolean;
	onImportText: (rows: ReturnType<typeof parseTaskImportLines>) => Promise<void>;
	onImportXlsx: (file: File) => Promise<void>;
}) {
	const [raw, setRaw] = useState("");
	const today = toISODate(new Date());
	const parsed = useMemo(
		() => parseTaskImportLines(raw, assignees, today),
		[raw, assignees, today],
	);

	useEffect(() => {
		if (open) setRaw("");
	}, [open]);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="批量导入任务"
			side="center"
			width={640}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">批量导入任务</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<div className="space-y-4 p-6 text-xs">
				{/* Excel 模板下载与上传 */}
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper p-3.5">
					<div>
						<div className="font-semibold text-foreground">
							方式一：上传标准 Excel (.xlsx)
						</div>
						<div className="mt-0.5 text-muted">
							下载模板填写任务名称、负责人、起始日期与持续天数后直接上传
						</div>
					</div>
					<div className="flex items-center gap-2">
						<a
							href="/api/v1/admin/templates/tasks.xlsx"
							download
							className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#dde2e9] bg-white px-3 font-medium text-ink-2 hover:bg-paper-2"
						>
							<Download className="size-3.5" />
							下载模板
						</a>
						<label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-brand px-3 font-semibold text-white hover:bg-brand-deep">
							<FileInput className="size-3.5" />
							上传 .xlsx
							<input
								type="file"
								accept=".xlsx"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) void onImportXlsx(f);
									e.target.value = "";
								}}
							/>
						</label>
					</div>
				</div>

				{/* 多行文本粘贴 */}
				<div className="space-y-2">
					<div className="flex items-center justify-between">
						<span className="font-semibold text-foreground">
							方式二：粘贴多行文本（格式：
							<code className="rounded bg-paper-2 px-1">
								任务名 | 负责人 | 起始日 | 持续天数 | 说明
							</code>
							）
						</span>
						<button
							type="button"
							onClick={() =>
								setRaw(
									`D栋监控立杆施工 | ${assignees[0]?.name || "林晨"} | ${today} | 4 | 完成6根立杆固定与防水密封\n安防告警短信对接 | ${assignees[1]?.name || "苏晴"} | ${today} | 3 | 对接短信与弹窗告警`,
								)
							}
							className="font-semibold text-brand hover:underline"
						>
							填入示例
						</button>
					</div>
					<textarea
						rows={4}
						value={raw}
						onChange={(e) => setRaw(e.target.value)}
						placeholder={`例如：\nA栋门禁联调 | 林晨 | ${today} | 5 | 完成全部通道测试`}
						className="w-full resize-none rounded-xl bg-paper-2 p-3 font-mono leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</div>

				{parsed.length > 0 && (
					<div className="max-h-40 overflow-auto rounded-xl border border-[#e7ebf0]">
						<table className="w-full border-collapse text-left text-xs">
							<thead>
								<tr className="border-b border-[#e7ebf0] bg-[#f8fafc] text-muted">
									<th className="px-3 py-2">任务名称</th>
									<th className="px-3 py-2">负责人</th>
									<th className="px-3 py-2">自动排期</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-[#eef1f5]">
								{parsed.map((r, i) => (
									<tr key={`${r.title}-${i}`}>
										<td className="px-3 py-1.5 font-semibold">{r.title}</td>
										<td className="px-3 py-1.5">
											{r.assigneeName || "暂不指派"}
											{r.assigneeName && !r.assigneeId && (
												<span className="ml-1 text-st-part-fg">
													(自动建档)
												</span>
											)}
										</td>
										<td className="num px-3 py-1.5 text-muted">
											{r.startDate} ~ {r.dueDate} ({r.durationDays}天)
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}

				<div className="flex justify-end gap-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="button"
						disabled={parsed.length === 0 || submitting}
						onClick={() => void onImportText(parsed)}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-45"
					>
						{submitting ? "导入中…" : `导入 ${parsed.length} 条任务`}
					</button>
				</div>
			</div>
		</Sheet>
	);
}

/* ===================== 4. 批量导入成员/用户弹窗（文本 + .xlsx） ===================== */

export function BatchImportMembersModal({
	open,
	onClose,
	title = "批量导入成员",
	existingKeys,
	submitting,
	onImportText,
	onImportXlsx,
}: {
	open: boolean;
	onClose: () => void;
	title?: string;
	existingKeys: Set<string>;
	submitting?: boolean;
	onImportText: (rawText: string) => Promise<void>;
	onImportXlsx: (file: File) => Promise<void>;
}) {
	const [raw, setRaw] = useState("");
	const preview = useMemo(() => parseAssigneePaste(raw, existingKeys), [raw, existingKeys]);

	useEffect(() => {
		if (open) setRaw("");
	}, [open]);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={title}
			side="center"
			width={520}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">{title}</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<div className="space-y-4 p-6 text-xs">
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper p-3.5">
					<span className="font-semibold text-foreground">Excel (.xlsx) 批量导入</span>
					<div className="flex items-center gap-2">
						<a
							href="/api/v1/admin/templates/members.xlsx"
							download
							className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#dde2e9] bg-white px-3 font-medium text-ink-2"
						>
							<Download className="size-3.5" />
							下载模板
						</a>
						<label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-brand px-3 font-semibold text-white">
							<FileInput className="size-3.5" />
							上传 .xlsx
							<input
								type="file"
								accept=".xlsx"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) void onImportXlsx(f);
									e.target.value = "";
								}}
							/>
						</label>
					</div>
				</div>

				<div className="space-y-2">
					<div className="flex items-center justify-between">
						<span className="text-muted">或粘贴多行文本（每行一位：姓名 部门）</span>
						<button
							type="button"
							onClick={() =>
								setRaw("张伟 弱电工程组\n李娜 质量验收组\n王强 现场运维组")
							}
							className="font-semibold text-brand hover:underline"
						>
							填入示例
						</button>
					</div>
					<textarea
						rows={4}
						value={raw}
						onChange={(e) => setRaw(e.target.value)}
						placeholder={"张伟 弱电工程组\n李娜 质量验收组"}
						className="w-full resize-none rounded-xl bg-paper-2 p-3 font-mono outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
					{preview.readyCount > 0 && (
						<div className="text-st-ok-fg">
							解析就绪：{preview.readyCount} 人
							{preview.duplicateCount > 0
								? `（跳过重复 ${preview.duplicateCount} 人）`
								: ""}
						</div>
					)}
				</div>

				<div className="flex justify-end gap-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="button"
						disabled={!raw.trim() || submitting}
						onClick={() => void onImportText(raw)}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-45"
					>
						{submitting ? "导入中…" : "确认导入"}
					</button>
				</div>
			</div>
		</Sheet>
	);
}

/* ===================== 5. 二维码与分享链接发布弹窗 ===================== */

export function ProjectShareModal({
	open,
	onClose,
	project,
	assignees,
	onRotateLink,
	onSavePasscode,
	onToggleSelfJoin,
}: {
	open: boolean;
	onClose: () => void;
	project: FormDTO;
	assignees: AssigneeDTO[];
	onRotateLink: () => Promise<void>;
	onSavePasscode: (passcode: string) => Promise<void>;
	onToggleSelfJoin: (allow: boolean) => Promise<void>;
}) {
	const [passInput, setPassInput] = useState("");
	const shareUrl = `${window.location.origin}/p/${project.share_token}`;

	const copyText = (text: string, label: string) => {
		void navigator.clipboard?.writeText(text);
		toast.success(`已复制${label}`);
	};

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="发布与分享项目"
			side="center"
			width={480}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">发布与二维码分享</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<div className="space-y-4 p-6 text-xs">
				<div className="flex flex-col items-center space-y-2 rounded-2xl bg-paper p-5 text-center">
					<div className="rounded-xl border border-[#e7ebf0] bg-white p-2.5">
						<QRCodeSVG value={shareUrl} size={156} fgColor="#0f1b2d" />
					</div>
					<div className="font-semibold text-foreground">{project.title}</div>
					<div className="text-muted">
						微信/手机扫码或打开链接即可加入任务组并填报进度
					</div>
				</div>

				<div className="space-y-1.5">
					<div className="flex items-center justify-between">
						<span className="font-semibold">公开分享链接</span>
						<button
							type="button"
							onClick={() => void onRotateLink()}
							className="inline-flex items-center gap-1 text-brand hover:underline"
						>
							<RefreshCw className="size-3" />
							重置链接
						</button>
					</div>
					<div className="flex gap-2">
						<input
							type="text"
							readOnly
							value={shareUrl}
							className="h-9 flex-1 rounded-xl bg-paper-2 px-3 font-mono text-[11.5px] text-ink-2"
						/>
						<button
							type="button"
							onClick={() => copyText(shareUrl, "项目分享链接")}
							className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-brand px-3.5 font-semibold text-white"
						>
							<Copy className="size-3.5" />
							复制
						</button>
					</div>
				</div>

				<div className="space-y-2.5 rounded-xl bg-paper p-3.5">
					<div className="flex items-center justify-between">
						<span className="flex items-center gap-1.5 font-semibold">
							<Lock className="size-3.5 text-muted" />
							免登录访问口令
						</span>
						<span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-ink-2">
							{project.has_passcode ? "已启用口令" : "当前免口令"}
						</span>
					</div>
					<div className="flex gap-2">
						<input
							type="text"
							value={passInput}
							onChange={(e) => setPassInput(e.target.value)}
							placeholder="输入 4–16 位新口令（留空点保存可取消口令）"
							className="h-8 flex-1 rounded-lg border border-[#dde2e9] bg-white px-2.5"
						/>
						<button
							type="button"
							onClick={async () => {
								await onSavePasscode(passInput.trim());
								setPassInput("");
							}}
							className="h-8 rounded-lg border border-[#dde2e9] bg-white px-3 font-semibold hover:bg-paper-2"
						>
							更新
						</button>
					</div>
					<label className="flex cursor-pointer items-center justify-between pt-1">
						<span className="text-muted">允许新成员扫码自主加入任务组</span>
						<input
							type="checkbox"
							checked={project.allow_self_join ?? true}
							onChange={(e) => void onToggleSelfJoin(e.target.checked)}
							className="accent-brand"
						/>
					</label>
				</div>

				{assignees.length > 0 && (
					<div className="space-y-1.5">
						<div className="font-semibold text-muted">成员个人直达链接</div>
						<div className="max-h-28 space-y-1 overflow-y-auto">
							{assignees.map((a) => (
								<div
									key={a.id}
									className="flex items-center justify-between rounded-lg bg-paper px-3 py-1.5"
								>
									<span className="font-medium">{a.display_name}</span>
									<button
										type="button"
										onClick={() =>
											copyText(
												`${shareUrl}?a=${a.id}`,
												`${a.name} 的直达链接`,
											)
										}
										className="font-medium text-brand hover:underline"
									>
										复制直达链接
									</button>
								</div>
							))}
						</div>
					</div>
				)}
			</div>
		</Sheet>
	);
}

/* ===================== 6. 一键复制项目（自动顺延排期）弹窗 ===================== */

export function DuplicateProjectModal({
	open,
	onClose,
	sourceTitle,
	submitting,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	sourceTitle: string;
	submitting?: boolean;
	onConfirm: (title: string, shiftStartDate: string | null) => Promise<void>;
}) {
	const today = toISODate(new Date());
	const [title, setTitle] = useState(`${sourceTitle}（副本）`);
	const [shiftStart, setShiftStart] = useState(today);

	useEffect(() => {
		if (!open) return;
		setTitle(`${sourceTitle}（副本）`);
		setShiftStart(today);
	}, [open, sourceTitle, today]);

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="复制项目模板"
			side="center"
			width={440}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">复制项目为新项目</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void onConfirm(
						title.trim() || `${sourceTitle}（副本）`,
						dateInputToISO(shiftStart),
					);
				}}
				className="space-y-4 p-6 text-xs"
			>
				<p className="text-muted">
					将复制所有成员与子任务（进度自动清零），并根据新的起始日期自动顺延所有任务的起止时间。
				</p>
				<label className="block space-y-1">
					<span className="font-semibold">新项目名称 *</span>
					<input
						type="text"
						required
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<label className="block space-y-1">
					<span className="font-semibold">新项目起始日期（自动顺延全部子任务排期）</span>
					<input
						type="date"
						value={shiftStart}
						onChange={(e) => setShiftStart(e.target.value)}
						className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				<div className="flex justify-end gap-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "复制中…" : "确认复制"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}

/* ===================== 7. 编辑单个任务弹窗（图文说明 + 起始/持续天数联动） ===================== */

export function EditSingleTaskModal({
	open,
	onClose,
	task,
	mode,
	uploadUrl,
	assignees = [],
	projectWarnDays = 5,
	projectUrgentDays = 2,
	submitting,
	onSave,
}: {
	open: boolean;
	onClose: () => void;
	task: IssueDTO | null;
	mode: "admin" | "member";
	uploadUrl: string;
	assignees?: AssigneeDTO[];
	projectWarnDays?: number;
	projectUrgentDays?: number;
	submitting?: boolean;
	onSave: (data: {
		title: string;
		description: string;
		photo_ids: string[];
		assignee_id?: string | null;
		start_at: string | null;
		due_at: string | null;
		warn_days_before?: number | null;
		urgent_days_before?: number | null;
	}) => Promise<void>;
}) {
	const today = toISODate(new Date());
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [assigneeId, setAssigneeId] = useState("");
	const [startDate, setStartDate] = useState(today);
	const [duration, setDuration] = useState(5);
	const [dueDate, setDueDate] = useState(calcDueDateByDuration(today, 5));
	const [warnOverride, setWarnOverride] = useState("");
	const [urgentOverride, setUrgentOverride] = useState("");
	const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);

	useEffect(() => {
		if (!open || !task) return;
		const s = extractISODate(task.start_at) || extractISODate(task.created_at) || today;
		const d = extractISODate(task.due_at) || s;
		setTitle(task.title);
		setDescription(task.description);
		setAssigneeId(task.assignee_id ?? "");
		setStartDate(s);
		setDueDate(d);
		setDuration(calcDurationDays(s, d));
		setWarnOverride(task.warn_days_before != null ? String(task.warn_days_before) : "");
		setUrgentOverride(task.urgent_days_before != null ? String(task.urgent_days_before) : "");
		setPhotos(
			task.original_photos.map((p) => ({
				localId: p.media_id,
				mediaId: p.media_id,
				thumbUrl: p.thumb_url,
				fullUrl: p.full_url,
				status: "done",
				progress: 100,
			})),
		);
	}, [open, task, today]);

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (!title.trim()) return toast.error("任务名称不能为空");
		if (dueDate < startDate) return toast.error("截止时间不能早于起始时间");
		if (photos.some((p) => p.status === "uploading")) return toast.error("图片仍在上传中");
		const w = warnOverride.trim() !== "" ? Number.parseInt(warnOverride, 10) : null;
		const u = urgentOverride.trim() !== "" ? Number.parseInt(urgentOverride, 10) : null;
		if (w !== null && u !== null && u > w)
			return toast.error("红色预警天数不能大于黄色预警天数");

		await onSave({
			title: title.trim(),
			description: description.trim(),
			photo_ids: photos
				.filter((p) => p.status === "done" && p.mediaId)
				.map((p) => p.mediaId as string),
			assignee_id: mode === "admin" ? assigneeId || null : undefined,
			start_at: dateInputToISO(startDate),
			due_at: dateInputToISO(dueDate),
			warn_days_before: mode === "admin" ? w : undefined,
			urgent_days_before: mode === "admin" ? u : undefined,
		});
	};

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel="编辑任务"
			side="center"
			width={540}
			className="p-0"
		>
			<div className="flex items-center justify-between border-b border-[#e7ebf0] px-6 py-4">
				<h3 className="font-display text-lg font-semibold">编辑任务</h3>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 items-center justify-center rounded-full bg-paper-2 text-muted"
				>
					<X className="size-4" />
				</button>
			</div>
			<form
				onSubmit={(e) => void handleSubmit(e)}
				className="max-h-[80vh] space-y-3.5 overflow-y-auto p-6 text-xs"
			>
				<label className="block space-y-1">
					<span className="font-semibold">任务名称 *</span>
					<input
						type="text"
						required
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						className="h-9 w-full rounded-xl bg-paper-2 px-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
				</label>
				{mode === "admin" && (
					<label className="block space-y-1">
						<span className="font-semibold">负责人</span>
						<select
							value={assigneeId}
							onChange={(e) => setAssigneeId(e.target.value)}
							className="h-9 w-full rounded-xl bg-paper-2 px-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						>
							<option value="">暂不指派</option>
							{assignees.map((a) => (
								<option key={a.id} value={a.id}>
									{a.display_name}
								</option>
							))}
						</select>
					</label>
				)}
				<div className="grid grid-cols-3 gap-2.5">
					<label className="block space-y-1">
						<span className="font-semibold">起始时间 *</span>
						<input
							type="date"
							required
							value={startDate}
							onChange={(e) => {
								const s = e.target.value;
								setStartDate(s);
								setDueDate(calcDueDateByDuration(s, duration));
							}}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">持续天数</span>
						<input
							type="number"
							min={1}
							max={365}
							value={duration}
							onChange={(e) => {
								const d = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
								setDuration(d);
								setDueDate(calcDueDateByDuration(startDate, d));
							}}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2.5 font-bold outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
					<label className="block space-y-1">
						<span className="font-semibold">截止时间 *</span>
						<input
							type="date"
							required
							value={dueDate}
							onChange={(e) => {
								setDueDate(e.target.value);
								setDuration(calcDurationDays(startDate, e.target.value));
							}}
							className="num h-9 w-full rounded-xl bg-paper-2 px-2 font-semibold outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</label>
				</div>
				<div className="space-y-2">
					<span className="block font-semibold">任务说明（文本 + 参考图片）</span>
					<textarea
						rows={2}
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						className="w-full resize-none rounded-xl bg-paper-2 p-2.5 outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
					/>
					<MobilePhotoUploader
						uploadUrl={uploadUrl}
						value={photos}
						onChange={setPhotos}
						maxCount={6}
						squareTiles
						disabled={submitting}
					/>
				</div>
				{mode === "admin" && (
					<div className="space-y-2 rounded-xl bg-paper p-3">
						<div className="font-semibold">
							独立截止提醒（留空继承项目默认：前 {projectWarnDays} 天黄 / 前{" "}
							{projectUrgentDays} 天红）
						</div>
						<div className="grid grid-cols-2 gap-3">
							<input
								type="number"
								min={0}
								max={180}
								value={warnOverride}
								onChange={(e) => setWarnOverride(e.target.value)}
								placeholder="黄色预警天数"
								className="num h-8 rounded-lg border border-[#dde2e9] bg-white px-2.5"
							/>
							<input
								type="number"
								min={0}
								max={180}
								value={urgentOverride}
								onChange={(e) => setUrgentOverride(e.target.value)}
								placeholder="红色预警天数"
								className="num h-8 rounded-lg border border-[#dde2e9] bg-white px-2.5"
							/>
						</div>
					</div>
				)}
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={onClose}
						className="h-9 rounded-xl bg-paper-2 px-4 font-medium text-ink-2"
					>
						取消
					</button>
					<button
						type="submit"
						disabled={submitting}
						className="h-9 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
					>
						{submitting ? "保存中…" : "保存修改"}
					</button>
				</div>
			</form>
		</Sheet>
	);
}
