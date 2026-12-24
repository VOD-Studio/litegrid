import { calendarDayDiff } from "@entities/form/model/due";
import { type AssigneeDTO, getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import {
	addDaysToISO,
	computeAverageProgress,
	computeTaskAlert,
	extractISODate,
	getTaskProgressPct,
	parseLocalDate,
	type TaskAlertLevel,
	toISODate,
} from "@entities/project/model/deadline";
import { cn } from "@shared/lib/cn";
import { LocateFixed } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export interface ProjectGanttChartProps {
	tasks: IssueDTO[];
	assignees?: AssigneeDTO[];
	projectWarnDays?: number;
	projectUrgentDays?: number;
	groupByMember?: boolean;
	activeTaskId?: string | null;
	onSelectTask: (task: IssueDTO) => void;
	/** 管理员模式下开启甘特条直接拖拽平移或拉长工期 */
	editableSchedule?: boolean;
	onScheduleChange?: (task: IssueDTO, nextStartISO: string, nextDueISO: string) => void;
}

type DragState = {
	task: IssueDTO;
	mode: "move" | "resize-end";
	originX: number;
	origStartISO: string;
	origDueISO: string;
	deltaDays: number;
};

const BAR_STYLES: Record<TaskAlertLevel, { track: string; fill: string; labelColor: string }> = {
	overdue: {
		track: "bg-[#fde5e3] border-[1.5px] border-[#c8372d]",
		fill: "bg-[#c8372d]",
		labelColor: "text-[#c8372d]",
	},
	red: {
		track: "bg-[#feeceb] border-[1.5px] border-[#dc4c41]",
		fill: "bg-[#dc4c41]",
		labelColor: "text-[#c8372d]",
	},
	yellow: {
		track: "bg-[#fdf3da] border-[1.5px] border-[#d4960d]",
		fill: "bg-[#d4960d]",
		labelColor: "text-[#9a6700]",
	},
	completed: {
		track: "bg-[#e3f3ea] border-[1.5px] border-[#23855a]",
		fill: "bg-[#23855a]",
		labelColor: "text-[#17683f]",
	},
	normal: {
		track: "bg-[#eef2ff] border-[1.5px] border-[#818cf8]",
		fill: "bg-[#4f46e5]",
		labelColor: "text-[#475569]",
	},
};

function fmtMD(iso: string): string {
	const d = parseLocalDate(iso);
	return d ? `${d.getMonth() + 1}/${d.getDate()}` : "--";
}

function clampDueAfterStart(rawDue: string, startISO: string): string {
	if (rawDue < startISO) return startISO;
	return rawDue;
}

/**
 * 工作任务甘特图：支持日/周刻度缩放、一键定位今天、按成员泳道分组，
 * 以及管理员模式下的鼠标拖拽平移/拉伸调整任务起止时间。
 */
export function ProjectGanttChart({
	tasks,
	assignees = [],
	projectWarnDays = 5,
	projectUrgentDays = 2,
	groupByMember = false,
	activeTaskId,
	onSelectTask,
	editableSchedule = false,
	onScheduleChange,
}: ProjectGanttChartProps) {
	const [zoom, setZoom] = useState<"day" | "week">("day");
	const [drag, setDrag] = useState<DragState | null>(null);
	const dragMovedRef = useRef(false);
	const scrollRef = useRef<HTMLDivElement>(null);

	const colW = zoom === "day" ? 38 : 22;
	const today = useMemo(() => {
		const n = new Date();
		return new Date(n.getFullYear(), n.getMonth(), n.getDate());
	}, []);
	const todayISO = useMemo(() => toISODate(today), [today]);

	const { minDate, totalDays, todayIdx } = useMemo(() => {
		let min = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 8);
		let max = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 16);
		for (const t of tasks) {
			const s = parseLocalDate(t.start_at ?? t.created_at);
			const e = parseLocalDate(t.due_at ?? t.start_at ?? t.created_at);
			if (s && s < min) min = new Date(s.getFullYear(), s.getMonth(), s.getDate() - 2);
			if (e && e > max) max = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 4);
		}
		const days = Math.max(20, calendarDayDiff(min, max) + 1);
		return { minDate: min, totalDays: days, todayIdx: calendarDayDiff(min, today) };
	}, [tasks, today]);

	const timelineW = totalDays * colW;

	const scrollToToday = () => {
		if (!scrollRef.current) return;
		const targetX = Math.max(0, todayIdx * colW - 200);
		scrollRef.current.scrollTo({ left: targetX, behavior: "smooth" });
	};

	// 全局拖拽事件监听（仅在管理员拖拽任务条时挂载）
	useEffect(() => {
		if (!drag) return;
		const onMove = (ev: MouseEvent) => {
			const dx = ev.clientX - drag.originX;
			if (Math.abs(dx) > 4) dragMovedRef.current = true;
			const delta = Math.round(dx / colW);
			setDrag((prev) => (prev ? { ...prev, deltaDays: delta } : null));
		};
		const onUp = () => {
			setDrag((prev) => {
				if (prev && prev.deltaDays !== 0 && onScheduleChange) {
					if (prev.mode === "move") {
						const nextStart = addDaysToISO(prev.origStartISO, prev.deltaDays);
						const nextDue = addDaysToISO(prev.origDueISO, prev.deltaDays);
						onScheduleChange(prev.task, nextStart, nextDue);
					} else {
						const rawDue = addDaysToISO(prev.origDueISO, prev.deltaDays);
						const nextDue = clampDueAfterStart(rawDue, prev.origStartISO);
						onScheduleChange(prev.task, prev.origStartISO, nextDue);
					}
				}
				return null;
			});
			setTimeout(() => {
				dragMovedRef.current = false;
			}, 40);
		};
		window.addEventListener("mousemove", onMove);
		window.addEventListener("mouseup", onUp);
		return () => {
			window.removeEventListener("mousemove", onMove);
			window.removeEventListener("mouseup", onUp);
		};
	}, [drag, colW, onScheduleChange]);

	const groups = useMemo(() => {
		if (!groupByMember) return [{ key: "all", header: null as string | null, items: tasks }];
		const out: Array<{ key: string; header: string; items: IssueDTO[] }> = [];
		const assignedIds = new Set<string>();
		for (const a of assignees) {
			const list = tasks.filter((t) => t.assignee_id === a.id);
			if (list.length > 0) {
				for (const t of list) assignedIds.add(t.id);
				out.push({
					key: a.id,
					header: `${a.name}${a.label ? `（${a.label}）` : ""} · ${list.length} 项 · 均进度 ${computeAverageProgress(list)}%`,
					items: list,
				});
			}
		}
		const remaining = tasks.filter((t) => !assignedIds.has(t.id));
		const byPerson = new Map<string, { name: string; label: string; items: IssueDTO[] }>();
		const unassigned: IssueDTO[] = [];
		for (const t of remaining) {
			const personKey = t.assignee_user_id || t.assignee_name.trim();
			if (!personKey) {
				unassigned.push(t);
				continue;
			}
			const existing = byPerson.get(personKey);
			if (existing) {
				existing.items.push(t);
			} else {
				byPerson.set(personKey, {
					name: t.assignee_name.trim() || "未命名成员",
					label: t.assignee_label.trim(),
					items: [t],
				});
			}
		}
		for (const [k, g] of byPerson.entries()) {
			out.push({
				key: `u:${k}`,
				header: `${g.name}${g.label ? `（${g.label}）` : ""} · ${g.items.length} 项 · 均进度 ${computeAverageProgress(g.items)}%`,
				items: g.items,
			});
		}
		if (unassigned.length > 0) {
			out.push({
				key: "unassigned",
				header: `待认领 / 未指派 · ${unassigned.length} 项`,
				items: unassigned,
			});
		}
		return out;
	}, [tasks, assignees, groupByMember]);

	const dayHeaders = useMemo(() => {
		return Array.from({ length: totalDays }, (_, i) => {
			const d = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate() + i);
			const isToday = calendarDayDiff(today, d) === 0;
			const isWknd = d.getDay() === 0 || d.getDay() === 6;
			return { idx: i, date: d, isToday, isWknd };
		});
	}, [minDate, totalDays, today]);

	if (tasks.length === 0) {
		return (
			<div className="rounded-2xl border border-[#e7ebf0] bg-white px-6 py-14 text-center text-[13.5px] text-muted">
				当前筛选条件下暂无任务
			</div>
		);
	}

	return (
		<div className="overflow-hidden rounded-2xl border border-[#e7ebf0] bg-white">
			{/* 顶部缩放、定位今天与图例栏 */}
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e7ebf0] bg-[#f8fafc] px-4 py-2 text-xs">
				<div className="flex flex-wrap items-center gap-3 text-muted">
					<span className="inline-flex items-center gap-1.5">
						<span className="size-2.5 rounded-xs bg-brand" />
						正常
					</span>
					<span className="inline-flex items-center gap-1.5">
						<span className="size-2.5 rounded-xs bg-[#d4960d]" />
						黄色预警
					</span>
					<span className="inline-flex items-center gap-1.5">
						<span className="size-2.5 rounded-xs bg-[#c8372d]" />
						红警 / 超期
					</span>
					<span className="inline-flex items-center gap-1.5">
						<span className="size-2.5 rounded-xs bg-st-ok" />
						已完成
					</span>
					{editableSchedule && (
						<span className="hidden text-[#8792a2] md:inline">
							· 支持拖拽任务条平移或拉伸右端调整工期
						</span>
					)}
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={scrollToToday}
						className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#dde2e9] bg-white px-2.5 font-medium text-ink-2 hover:bg-paper-2"
					>
						<LocateFixed className="size-3.5 text-brand" />
						定位今天
					</button>
					<div className="inline-flex rounded-lg bg-[#e7ebf0] p-0.5">
						<button
							type="button"
							onClick={() => setZoom("day")}
							className={cn(
								"rounded-md px-2.5 py-1 font-medium transition-colors",
								zoom === "day"
									? "bg-white text-foreground shadow-2xs"
									: "text-muted hover:text-foreground",
							)}
						>
							日视图
						</button>
						<button
							type="button"
							onClick={() => setZoom("week")}
							className={cn(
								"rounded-md px-2.5 py-1 font-medium transition-colors",
								zoom === "week"
									? "bg-white text-foreground shadow-2xs"
									: "text-muted hover:text-foreground",
							)}
						>
							周览
						</button>
					</div>
				</div>
			</div>

			{/* 甘特图主体 */}
			<div ref={scrollRef} className="overflow-x-auto">
				<div style={{ minWidth: 272 + timelineW }}>
					{/* 日历头 */}
					<div className="flex border-b border-[#e7ebf0] bg-[#f8fafc]">
						<div className="sticky left-0 z-20 flex h-11 w-[272px] shrink-0 items-center justify-between border-r border-[#e7ebf0] bg-[#f8fafc] px-4 text-xs font-semibold text-muted">
							<span>任务名称</span>
							<span>进度</span>
						</div>
						<div className="flex">
							{dayHeaders.map((h) => {
								const showLabel =
									zoom === "day" || h.date.getDay() === 1 || h.isToday;
								return (
									<div
										key={h.idx}
										style={{ width: colW }}
										className={cn(
											"flex h-11 shrink-0 select-none flex-col items-center justify-center border-r border-[#eef1f5] text-xs",
											h.isToday
												? "bg-st-rej-soft/75 font-bold"
												: h.isWknd
													? "bg-[#f8fafc] text-[#8792a2]"
													: "text-muted",
										)}
									>
										{h.isToday ? (
											<span className="rounded bg-[#c8372d] px-1.5 py-0.5 text-[11px] text-white">
												今天
											</span>
										) : showLabel ? (
											<>
												<span
													className={cn(
														"num",
														h.date.getDate() === 1 &&
															"font-bold text-foreground",
													)}
												>
													{h.date.getDate() === 1
														? `${h.date.getMonth() + 1}/1`
														: h.date.getDate()}
												</span>
												<span className="text-[11px] opacity-70">
													{"日一二三四五六"[h.date.getDay()]}
												</span>
											</>
										) : (
											<span className="opacity-35">·</span>
										)}
									</div>
								);
							})}
						</div>
					</div>

					{/* 分组与任务行 */}
					{groups.map((grp) => (
						<div key={grp.key}>
							{grp.header && (
								<div className="flex border-b border-[#e7ebf0] bg-paper">
									<div className="sticky left-0 z-10 w-[272px] shrink-0 border-r border-[#e7ebf0] bg-paper px-4 py-1.5 text-xs font-bold text-ink-2">
										{grp.header}
									</div>
									<div style={{ width: timelineW }} />
								</div>
							)}

							{grp.items.map((t) => {
								const pct = getTaskProgressPct(t);
								const al = computeTaskAlert(
									t,
									projectWarnDays,
									projectUrgentDays,
									today,
								);
								const tone = BAR_STYLES[al.level];
								const origStartISO =
									extractISODate(t.start_at) ||
									extractISODate(t.created_at) ||
									todayISO;
								const origDueISO = extractISODate(t.due_at) || origStartISO;

								const isDragging = drag?.task.id === t.id;
								const previewStartISO =
									isDragging && drag.mode === "move"
										? addDaysToISO(origStartISO, drag.deltaDays)
										: origStartISO;
								const previewDueISO = isDragging
									? clampDueAfterStart(
											addDaysToISO(origDueISO, drag.deltaDays),
											previewStartISO,
										)
									: origDueISO;

								const sDate = parseLocalDate(previewStartISO) ?? today;
								const eDate = parseLocalDate(previewDueISO) ?? sDate;
								const startIdx = calendarDayDiff(minDate, sDate);
								const span = Math.max(1, calendarDayDiff(sDate, eDate) + 1);
								const leftPx = startIdx * colW + 3;
								const widthPx = Math.max(colW - 6, span * colW - 6);
								const isActive = activeTaskId === t.id;

								return (
									<div
										key={t.id}
										onClick={() => {
											if (!dragMovedRef.current) onSelectTask(t);
										}}
										onKeyDown={(e) => {
											if (e.key === "Enter" || e.key === " ") {
												e.preventDefault();
												onSelectTask(t);
											}
										}}
										role="button"
										tabIndex={0}
										className={cn(
											"flex cursor-pointer border-b border-[#eef1f5] transition-colors hover:bg-[#f8fafc]",
											isActive && "bg-brand-soft/45",
										)}
									>
										{/* 左侧冻结任务名列 */}
										<div
											className={cn(
												"sticky left-0 z-10 flex w-[272px] shrink-0 items-center gap-2.5 border-r border-[#e7ebf0] px-3.5 py-2.5",
												isActive ? "bg-[#f0f5ff]" : "bg-white",
											)}
										>
											<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-deep">
												{(t.assignee_name || "待").slice(0, 1)}
											</span>
											<div className="min-w-0 flex-1">
												<div className="flex items-center gap-1">
													<span className="truncate text-[13px] font-semibold text-foreground">
														{getIssueDisplayTitle(t)}
													</span>
													{t.created_by_role === "member" && (
														<span className="shrink-0 rounded bg-paper-2 px-1 text-[11px] text-muted">
															自建
														</span>
													)}
												</div>
												<div className="num mt-0.5 truncate text-xs text-muted">
													{t.assignee_name || "未指派"} ·{" "}
													{fmtMD(previewStartISO)}–{fmtMD(previewDueISO)}
												</div>
											</div>
											<span className="num shrink-0 text-xs font-bold text-foreground">
												{pct}%
											</span>
										</div>

										{/* 右侧甘特时间轴 */}
										<div
											className="relative flex h-[52px] items-center"
											style={{ width: timelineW }}
										>
											<div className="pointer-events-none absolute inset-0 flex">
												{dayHeaders.map((h) => (
													<div
														key={h.idx}
														style={{ width: colW }}
														className={cn(
															"h-full shrink-0 border-r border-[#f1f4f8]",
															h.isToday
																? "bg-st-rej-soft/35"
																: h.isWknd
																	? "bg-[#f8fafc]"
																	: "",
														)}
													/>
												))}
											</div>
											{todayIdx >= 0 && todayIdx < totalDays && (
												<div
													className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-[#c8372d]/60"
													style={{ left: todayIdx * colW + colW / 2 }}
												/>
											)}

											{/* 任务条 */}
											<div
												onMouseDown={(ev) => {
													if (!editableSchedule) return;
													ev.stopPropagation();
													setDrag({
														task: t,
														mode: "move",
														originX: ev.clientX,
														origStartISO,
														origDueISO,
														deltaDays: 0,
													});
												}}
												className={cn(
													"group/bar absolute z-10 flex h-7 items-center overflow-hidden rounded-lg transition-shadow",
													tone.track,
													editableSchedule &&
														"cursor-grab active:cursor-grabbing",
													isDragging && "shadow-md ring-2 ring-brand/40",
												)}
												style={{ left: leftPx, width: widthPx }}
												title={`${getIssueDisplayTitle(t)} | ${previewStartISO} ~ ${previewDueISO} | ${pct}%`}
											>
												<div
													className={cn(
														"absolute inset-y-0 left-0 opacity-90",
														tone.fill,
													)}
													style={{ width: `${pct}%` }}
												/>
												<span
													className={cn(
														"num relative z-10 truncate px-2 text-xs font-semibold",
														pct >= 45
															? "text-white"
															: "text-foreground",
													)}
												>
													{pct}%
												</span>
												{/* 右侧拉伸手柄（仅管理员可拖拽调工期） */}
												{editableSchedule && (
													<span
														onMouseDown={(ev) => {
															ev.stopPropagation();
															setDrag({
																task: t,
																mode: "resize-end",
																originX: ev.clientX,
																origStartISO,
																origDueISO,
																deltaDays: 0,
															});
														}}
														className="absolute inset-y-0 right-0 z-20 w-2.5 cursor-ew-resize bg-transparent group-hover/bar:bg-black/15"
														title="拖动调整截止日期"
													/>
												)}
											</div>

											<span
												className={cn(
													"pointer-events-none absolute z-10 whitespace-nowrap text-xs font-medium",
													tone.labelColor,
												)}
												style={{ left: leftPx + widthPx + 8 }}
											>
												{al.shortLabel}
											</span>
										</div>
									</div>
								);
							})}
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
