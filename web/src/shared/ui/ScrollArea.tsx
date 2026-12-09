import { cn } from "@shared/lib/cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
	type CSSProperties,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	type UIEvent as ReactUIEvent,
	type Ref,
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";

export interface ScrollAreaProps {
	children: ReactNode;
	/** 外层（定高 / 最大高度 / 定位在这里给） */
	className?: string;
	/** 外层内联样式（如动态定位与过渡） */
	style?: CSSProperties;
	/** 视口额外样式；默认提供 4px 内边距以防子控件焦点环被裁，可通过工具类直接覆盖 */
	viewportClassName?: string;
	orientation?: "vertical" | "horizontal" | "both";
	/** 顶部渐隐的起始偏移（px），用于让出吸顶表头 */
	fadeTopOffset?: number;
	/** 左侧渐隐的起始偏移（px），用于让出吸顶首列 */
	fadeLeftOffset?: number;
	/** 横向可滚时在两侧显示翻页按钮 */
	pageButtons?: boolean;
	/** 渐隐色，默认 surface（白） */
	fadeColor?: string;
	/** 视口元素引用（悬停滑块等需要挂在视口上） */
	viewportRef?: Ref<HTMLDivElement | null>;
	/** 视口额外属性（例如 data-hl-root 配套的类名、role、onScroll） */
	viewportProps?: React.HTMLAttributes<HTMLDivElement>;
	"aria-label"?: string;
}

interface Metrics {
	top: number;
	left: number;
	vh: number;
	sh: number;
	cw: number;
	sw: number;
}

const EDGE = 3;
const THICK = 6;
const MIN_THUMB = 30;

/**
 * 滚动区域（对应 violet ScrollArea）：原生滚动视口 + 隐藏系统滚动条 + 覆盖式 6px 滑块（可拖动）。
 * 滑块在滚动或悬停时 150ms 显示，停止 800ms 后 300ms 淡出；按可滚方向出现 24px 边缘渐隐。
 */
export function ScrollArea({
	children,
	className,
	style,
	viewportClassName,
	orientation = "vertical",
	fadeTopOffset = 0,
	fadeLeftOffset = 0,
	pageButtons = false,
	fadeColor = "var(--surface)",
	viewportRef,
	viewportProps,
	"aria-label": ariaLabel,
}: ScrollAreaProps) {
	const vp = useRef<HTMLDivElement>(null);
	useImperativeHandle(viewportRef, () => vp.current as HTMLDivElement, []);
	const [m, setM] = useState<Metrics>({ top: 0, left: 0, vh: 0, sh: 0, cw: 0, sw: 0 });
	const [live, setLive] = useState(false);
	const idle = useRef<number>(0);
	const frame = useRef(0);

	const read = useCallback(() => {
		const el = vp.current;
		if (!el) return;
		setM((prev) => {
			const next = {
				top: el.scrollTop,
				left: el.scrollLeft,
				vh: el.clientHeight,
				sh: el.scrollHeight,
				cw: el.clientWidth,
				sw: el.scrollWidth,
			};
			return prev.top === next.top &&
				prev.left === next.left &&
				prev.vh === next.vh &&
				prev.sh === next.sh &&
				prev.cw === next.cw &&
				prev.sw === next.sw
				? prev
				: next;
		});
	}, []);

	useEffect(() => {
		const el = vp.current;
		if (!el) return;
		read();
		// 测试环境（jsdom）没有 ResizeObserver，只按滚动事件更新
		if (typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(read);
		ro.observe(el);
		for (const child of Array.from(el.children)) ro.observe(child);
		const mo = new MutationObserver(() => {
			for (const child of Array.from(el.children)) ro.observe(child);
			read();
		});
		mo.observe(el, { childList: true, subtree: false });
		return () => {
			ro.disconnect();
			mo.disconnect();
			cancelAnimationFrame(frame.current);
			window.clearTimeout(idle.current);
		};
	}, [read]);

	const onScroll = (e: ReactUIEvent<HTMLDivElement>) => {
		cancelAnimationFrame(frame.current);
		frame.current = requestAnimationFrame(read);
		setLive(true);
		window.clearTimeout(idle.current);
		idle.current = window.setTimeout(() => setLive(false), 800);
		viewportProps?.onScroll?.(e);
	};

	const vMax = Math.max(0, m.sh - m.vh);
	const hMax = Math.max(0, m.sw - m.cw);
	const showV = orientation !== "horizontal" && vMax > 1;
	const showH = orientation !== "vertical" && hMax > 1;
	const vTrack = Math.max(0, m.vh - EDGE * 2 - (showH ? THICK + EDGE : 0) - fadeTopOffset);
	const hTrack = Math.max(0, m.cw - EDGE * 2 - (showV ? THICK + EDGE : 0));
	const vThumb = showV ? Math.max(MIN_THUMB, (vTrack * m.vh) / m.sh) : 0;
	const hThumb = showH ? Math.max(MIN_THUMB, (hTrack * m.cw) / m.sw) : 0;
	const vPos = showV ? (m.top / vMax) * (vTrack - vThumb) : 0;
	const hPos = showH ? (m.left / hMax) * (hTrack - hThumb) : 0;

	const drag = (axis: "v" | "h") => (e: ReactPointerEvent<HTMLSpanElement>) => {
		const el = vp.current;
		if (!el) return;
		e.preventDefault();
		const start = axis === "v" ? e.clientY : e.clientX;
		const origin = axis === "v" ? el.scrollTop : el.scrollLeft;
		const ratio =
			axis === "v"
				? vMax / Math.max(1, vTrack - vThumb)
				: hMax / Math.max(1, hTrack - hThumb);
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			const delta = ((axis === "v" ? ev.clientY : ev.clientX) - start) * ratio;
			if (axis === "v") el.scrollTop = origin + delta;
			else el.scrollLeft = origin + delta;
		};
		const up = () => {
			target.removeEventListener("pointermove", move);
			target.removeEventListener("pointerup", up);
			target.removeEventListener("pointercancel", up);
		};
		target.addEventListener("pointermove", move);
		target.addEventListener("pointerup", up);
		target.addEventListener("pointercancel", up);
	};

	const page = (dir: 1 | -1) => {
		const el = vp.current;
		if (!el) return;
		el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
	};

	const outerStyle = { ...style, "--sa-fade": fadeColor } as CSSProperties;
	const bar =
		"pointer-events-none absolute z-[6] opacity-0 transition-opacity duration-300 delay-[800ms] group-hover/sa:opacity-100 group-hover/sa:delay-0 group-hover/sa:duration-150 motion-reduce:opacity-100";
	const thumb =
		"pointer-events-auto absolute rounded-full bg-[rgba(15,27,45,0.24)] hover:bg-[rgba(15,27,45,0.38)] active:bg-[rgba(15,27,45,0.45)]";

	return (
		<div className={cn("group/sa lg-sa", className)} style={outerStyle}>
			<div
				{...viewportProps}
				ref={vp}
				onScroll={onScroll}
				// 视口是可滚动区域，键盘可聚焦以便用方向键滚动
				// biome-ignore lint/a11y/noNoninteractiveTabindex: 可滚动区域需要能被键盘聚焦
				tabIndex={0}
				role="region"
				aria-label={ariaLabel ?? viewportProps?.["aria-label"]}
				className={cn(
					"lg-sa__viewport",
					orientation === "vertical" && "overflow-x-hidden overflow-y-auto",
					orientation === "horizontal" && "overflow-x-auto overflow-y-hidden",
					orientation === "both" && "overflow-auto",
					viewportProps?.className,
					viewportClassName,
				)}
			>
				{children}
			</div>

			{/* 边缘渐隐 */}
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-x-0 z-[5] h-6 bg-gradient-to-b from-[var(--sa-fade)] to-transparent transition-opacity duration-200",
					showV && m.top > 1 ? "opacity-100" : "opacity-0",
				)}
				style={{ top: fadeTopOffset }}
			/>
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-6 bg-gradient-to-t from-[var(--sa-fade)] to-transparent transition-opacity duration-200",
					showV && m.top < vMax - 1 ? "opacity-100" : "opacity-0",
				)}
			/>
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-y-0 z-[5] w-6 bg-gradient-to-r from-[var(--sa-fade)] to-transparent transition-opacity duration-200",
					showH && m.left > 1 ? "opacity-100" : "opacity-0",
				)}
				style={{ left: fadeLeftOffset }}
			/>
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-y-0 right-0 z-[5] w-6 bg-gradient-to-l from-[var(--sa-fade)] to-transparent transition-opacity duration-200",
					showH && m.left < hMax - 1 ? "opacity-100" : "opacity-0",
				)}
			/>

			{/* 覆盖式滑块 */}
			{showV && (
				<div
					aria-hidden="true"
					className={cn(bar, live && "opacity-100 delay-0 duration-150")}
					style={{ right: EDGE, top: EDGE + fadeTopOffset, width: THICK, height: vTrack }}
				>
					<span
						onPointerDown={drag("v")}
						className={cn(thumb, "left-0 w-full")}
						style={{ top: vPos, height: vThumb }}
					/>
				</div>
			)}
			{showH && (
				<div
					aria-hidden="true"
					className={cn(bar, live && "opacity-100 delay-0 duration-150")}
					style={{ left: EDGE, bottom: EDGE, height: THICK, width: hTrack }}
				>
					<span
						onPointerDown={drag("h")}
						className={cn(thumb, "top-0 h-full")}
						style={{ left: hPos, width: hThumb }}
					/>
				</div>
			)}

			{pageButtons && showH && (
				<>
					<button
						type="button"
						onClick={() => page(-1)}
						aria-label="向左翻页"
						className={cn(
							"absolute top-1/2 z-[7] flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-2 shadow-[0_4px_24px_rgb(0_0_0/0.12)] transition-opacity duration-200",
							m.left > 1 ? "opacity-100" : "pointer-events-none opacity-0",
						)}
						style={{ left: fadeLeftOffset + 6 }}
					>
						<ChevronLeft className="size-4" />
					</button>
					<button
						type="button"
						onClick={() => page(1)}
						aria-label="向右翻页"
						className={cn(
							"absolute top-1/2 right-2 z-[7] flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-2 shadow-[0_4px_24px_rgb(0_0_0/0.12)] transition-opacity duration-200",
							m.left < hMax - 1 ? "opacity-100" : "pointer-events-none opacity-0",
						)}
					>
						<ChevronRight className="size-4" />
					</button>
				</>
			)}
		</div>
	);
}
