import { type CalendarDate, getLocalTimeZone, parseDate, today } from "@internationalized/date";
import { cn } from "@shared/lib/cn";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useContext, useState } from "react";
import {
	Button,
	CalendarCell,
	CalendarGrid,
	CalendarGridBody,
	CalendarGridHeader,
	CalendarHeaderCell,
	Dialog,
	DialogTrigger,
	I18nProvider,
	Popover,
	RangeCalendar,
	RangeCalendarStateContext,
} from "react-aria-components";
import { LIST_HIGHLIGHT_ITEM, ListHighlight } from "./ListHighlight";

/** 闭区间日期范围，均为本地 YYYY-MM-DD。 */
export interface DateRange {
	from: string;
	to: string;
}

export interface DateRangePreset {
	label: string;
	/** 右侧灰色补充说明 */
	hint?: string;
	range: DateRange;
}

export interface DateRangePickerProps {
	value: DateRange;
	onChange: (next: DateRange) => void;
	presets?: DateRangePreset[];
	/** 最早可选日期（例如最早一条数据的日期） */
	min?: string;
	/** 最晚可选日期，默认今天 */
	max?: string;
	className?: string;
}

/** 「12 月 9 日」 */
export function formatMonthDay(iso: string): string {
	const d = parseDate(iso);
	return `${d.month} 月 ${d.day} 日`;
}

/** 闭区间天数 */
export function rangeDays(range: DateRange): number {
	const a = parseDate(range.from);
	const b = parseDate(range.to);
	return Math.round((b.toDate("UTC").getTime() - a.toDate("UTC").getTime()) / 86_400_000) + 1;
}

function MonthTitle({ offset }: { offset: number }) {
	const state = useContext(RangeCalendarStateContext);
	if (!state) return null;
	const m = state.visibleRange.start.add({ months: offset });
	return (
		<span className="num flex-1 text-center text-[13.5px] font-semibold">
			{m.year} 年 {m.month} 月
		</span>
	);
}

function MonthGrid({ offset, todayDate }: { offset: number; todayDate: CalendarDate }) {
	return (
		<div className="w-[252px]">
			<div className="flex h-8 items-center">
				{offset === 0 ? (
					<Button
						slot="previous"
						aria-label="上个月"
						className="flex size-7 items-center justify-center rounded-lg text-muted outline-none hover:bg-mist hover:text-foreground data-[focus-visible]:shadow-[inset_0_0_0_2px_var(--color-brand)]"
					>
						<ChevronLeft className="size-4" />
					</Button>
				) : (
					<span className="size-7" />
				)}
				<MonthTitle offset={offset} />
				{offset === 1 ? (
					<Button
						slot="next"
						aria-label="下个月"
						className="flex size-7 items-center justify-center rounded-lg text-muted outline-none hover:bg-mist hover:text-foreground disabled:opacity-35 data-[focus-visible]:shadow-[inset_0_0_0_2px_var(--color-brand)]"
					>
						<ChevronRight className="size-4" />
					</Button>
				) : (
					<span className="size-7" />
				)}
			</div>
			<CalendarGrid
				offset={{ months: offset }}
				className="mt-1.5 border-separate border-spacing-y-0.5"
			>
				<CalendarGridHeader>
					{(day) => (
						<CalendarHeaderCell className="h-6 w-9 text-xs font-normal text-muted">
							{day}
						</CalendarHeaderCell>
					)}
				</CalendarGridHeader>
				<CalendarGridBody>
					{(date) => (
						<CalendarCell
							date={date}
							className={({
								isSelected,
								isSelectionStart,
								isSelectionEnd,
								isOutsideMonth,
							}) =>
								cn(
									"flex h-[34px] w-9 items-center justify-center outline-none",
									isOutsideMonth && "invisible",
									isSelected &&
										!isSelectionStart &&
										!isSelectionEnd &&
										"bg-brand-soft",
									isSelectionStart &&
										!isSelectionEnd &&
										"bg-[linear-gradient(90deg,transparent_50%,var(--color-brand-soft)_50%)]",
									isSelectionEnd &&
										!isSelectionStart &&
										"bg-[linear-gradient(90deg,var(--color-brand-soft)_50%,transparent_50%)]",
								)
							}
						>
							{({
								isSelectionStart,
								isSelectionEnd,
								isDisabled,
								isUnavailable,
								isFocusVisible,
								isHovered,
							}) => {
								const edge = isSelectionStart || isSelectionEnd;
								return (
									<span
										className={cn(
											"num flex size-8 items-center justify-center rounded-[9px] text-[13px] transition-colors",
											edge && "bg-brand font-semibold text-white",
											!edge && isHovered && !isDisabled && "bg-mist",
											(isDisabled || isUnavailable) &&
												"cursor-default text-[#b8c0cc]",
											!edge &&
												date.compare(todayDate) === 0 &&
												"shadow-[inset_0_0_0_1.5px_var(--color-mist-2)]",
											isFocusVisible &&
												"shadow-[inset_0_0_0_2px_var(--color-brand)]",
										)}
									>
										{date.day}
									</span>
								);
							}}
						</CalendarCell>
					)}
				</CalendarGridBody>
			</CalendarGrid>
		</div>
	);
}

/**
 * 日期范围选择器（对应 violet DateRangePicker）：左侧预设 + 双月日历 + 草稿确认。
 * 先点开始、再点结束，悬停预览区间；点「应用」才生效，取消不改动当前值。
 */
export function DateRangePicker({
	value,
	onChange,
	presets = [],
	min,
	max,
	className,
}: DateRangePickerProps) {
	const todayDate = today(getLocalTimeZone());
	const maxDate = max ? parseDate(max) : todayDate;
	const minDate = min ? parseDate(min) : undefined;
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState<{ start: CalendarDate; end: CalendarDate } | null>(null);
	const [focused, setFocused] = useState<CalendarDate>(parseDate(value.to));

	const openChange = (next: boolean) => {
		if (next) {
			setDraft({ start: parseDate(value.from), end: parseDate(value.to) });
			setFocused(parseDate(value.to));
		}
		setOpen(next);
	};

	const draftRange = draft ? { from: draft.start.toString(), to: draft.end.toString() } : null;
	const isPreset = (p: DateRangePreset) =>
		draftRange?.from === p.range.from && draftRange?.to === p.range.to;

	return (
		<DialogTrigger isOpen={open} onOpenChange={openChange}>
			<Button
				className={cn(
					"inline-flex h-9 items-center gap-2 rounded-[10px] px-3 font-medium text-ink-2 outline-none transition-colors",
					open
						? "bg-white shadow-[inset_0_0_0_1.5px_var(--color-brand)]"
						: "bg-paper-2 hover:bg-mist",
					"data-[focus-visible]:shadow-[inset_0_0_0_1.5px_var(--color-brand)]",
					className,
				)}
			>
				<CalendarDays className="size-4 shrink-0" />
				<span className="num w-[178px] text-left whitespace-nowrap">
					{formatMonthDay(value.from)} – {formatMonthDay(value.to)}
				</span>
				<span
					className={cn(
						"num inline-flex h-[22px] min-w-[48px] shrink-0 items-center justify-center rounded-md px-1.5 text-xs",
						open ? "bg-brand-soft text-brand-deep" : "bg-white text-muted",
					)}
				>
					{rangeDays(value)} 天
				</span>
				<ChevronDown className="size-3.5 shrink-0" />
			</Button>
			<Popover
				placement="bottom start"
				offset={8}
				className="lg-popover overflow-hidden !p-0"
			>
				<Dialog aria-label="选择日期范围" className="outline-none">
					{({ close }) => (
						<I18nProvider locale="zh-CN">
							<div className="flex">
								{presets.length > 0 && (
									<ListHighlight
										color="#ffffff"
										radius={8}
										className="flex w-[136px] flex-col gap-0.5 bg-paper px-1.5 py-2.5"
									>
										{presets.map((p) => (
											<button
												key={p.label}
												type="button"
												{...LIST_HIGHLIGHT_ITEM}
												onClick={() => {
													const next = {
														start: parseDate(p.range.from),
														end: parseDate(p.range.to),
													};
													setDraft(next);
													setFocused(next.end);
												}}
												className={cn(
													"flex h-[34px] items-center justify-between rounded-lg px-2.5 text-[13px] outline-none",
													isPreset(p)
														? "bg-white font-medium text-brand-deep shadow-[0_1px_2px_rgba(15,27,45,0.06)]"
														: "text-ink-2",
												)}
											>
												{p.label}
												{p.hint && (
													<span className="num text-[11.5px] text-muted">
														{p.hint}
													</span>
												)}
											</button>
										))}
									</ListHighlight>
								)}
								<RangeCalendar
									aria-label="日期范围"
									value={draft}
									onChange={setDraft}
									focusedValue={focused}
									onFocusChange={setFocused}
									visibleDuration={{ months: 2 }}
									minValue={minDate}
									maxValue={maxDate}
									firstDayOfWeek="mon"
									className="flex gap-[22px] px-[18px] pt-3.5 pb-1.5"
								>
									<MonthGrid offset={0} todayDate={todayDate} />
									<MonthGrid offset={1} todayDate={todayDate} />
								</RangeCalendar>
							</div>
							<div className="flex items-center gap-2 bg-paper py-2.5 pr-3.5 pl-[18px]">
								<span className="num text-[13px] text-ink-2">
									{draftRange
										? `${formatMonthDay(draftRange.from)} – ${formatMonthDay(draftRange.to)} · ${rangeDays(draftRange)} 天`
										: "先点开始日期，再点结束日期"}
								</span>
								<span className="text-[12.5px] text-muted">灰色日期没有数据</span>
								<span className="flex-1" />
								<button
									type="button"
									onClick={close}
									className="h-8 rounded-[10px] px-3 font-medium text-ink-2 hover:bg-mist"
								>
									取消
								</button>
								<button
									type="button"
									disabled={!draftRange}
									onClick={() => {
										if (!draftRange) return;
										onChange(draftRange);
										close();
									}}
									className="h-8 rounded-[10px] bg-brand px-3.5 font-medium text-white hover:bg-brand-deep disabled:opacity-50"
								>
									应用
								</button>
							</div>
						</I18nProvider>
					)}
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}
