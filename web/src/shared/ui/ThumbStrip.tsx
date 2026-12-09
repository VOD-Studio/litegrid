import { cn } from "@shared/lib/cn";
import { type ReactNode, useEffect, useRef } from "react";

export interface ThumbStripProps {
	photos: Array<{ thumbUrl: string }>;
	/** 当前选中下标；null 表示这一组没有选中项 */
	active: number | null;
	onSelect: (index: number) => void;
	/** 双击打开大图 */
	onOpen?: (index: number) => void;
	/** 左侧组名 */
	label?: ReactNode;
	/** 每张缩略图的可访问名称 */
	itemLabel: (index: number) => string;
	/** dark 用于深色背景 */
	tone?: "light" | "dark";
	/** 左侧组名宽度：fixed 用于多行上下对齐，auto 用于单行紧凑排布 */
	labelWidth?: "fixed" | "auto";
	size?: "md" | "sm";
	className?: string;
}

/**
 * 缩略图条：选中环画在缩略图内侧（::after inset），横向滚动容器留 3px 内边距，
 * 任何 overflow 容器都裁不到；选中项始终滚到可见范围内，不做位移动画。
 */
export function ThumbStrip({
	photos,
	active,
	onSelect,
	onOpen,
	label,
	itemLabel,
	tone = "light",
	labelWidth = "fixed",
	size = "md",
	className,
}: ThumbStripProps) {
	const list = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const el = list.current;
		if (!el || active === null) return;
		const item = el.children[active] as HTMLElement | undefined;
		if (!item) return;
		const pad = 3;
		const start = item.offsetLeft - pad;
		const end = item.offsetLeft + item.offsetWidth + pad;
		if (start < el.scrollLeft) el.scrollLeft = start;
		else if (end > el.scrollLeft + el.clientWidth) el.scrollLeft = end - el.clientWidth;
	}, [active]);

	if (!photos.length) return null;
	const ring =
		tone === "light"
			? "after:shadow-[inset_0_0_0_2px_var(--color-brand),inset_0_0_0_3.5px_#fff]"
			: "after:shadow-[inset_0_0_0_2px_#fff,inset_0_0_0_3.5px_rgba(10,18,32,0.6)]";

	return (
		<div className={cn("flex min-w-0 items-center gap-1.5", className)}>
			{label && (
				<span
					className={cn(
						"shrink-0 text-[12.5px]",
						tone === "light"
							? labelWidth === "auto"
								? "px-1 text-muted"
								: "w-14 text-muted"
							: "px-1 text-white/55",
					)}
				>
					{label}
				</span>
			)}
			<div
				ref={list}
				className="flex min-w-0 gap-1.5 overflow-x-auto p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				{photos.map((p, i) => {
					const on = i === active;
					return (
						<button
							key={`${i}-${p.thumbUrl}`}
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onSelect(i);
							}}
							onDoubleClick={onOpen ? () => onOpen(i) : undefined}
							aria-label={itemLabel(i)}
							aria-pressed={on}
							className={cn(
								"relative shrink-0 overflow-hidden outline-none transition-opacity duration-150",
								tone === "light" && "bg-paper-2",
								"after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:transition-shadow after:duration-150",
								"focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-brand)]",
								size === "md"
									? "h-[46px] w-[60px] rounded-[9px]"
									: "h-[34px] w-11 rounded-[7px]",
								on ? cn("opacity-100", ring) : "opacity-65 hover:opacity-100",
							)}
						>
							<img
								src={p.thumbUrl}
								alt=""
								loading="lazy"
								draggable={false}
								className="size-full object-cover"
							/>
						</button>
					);
				})}
			</div>
		</div>
	);
}
