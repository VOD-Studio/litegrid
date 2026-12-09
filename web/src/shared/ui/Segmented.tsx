import { cn } from "@shared/lib/cn";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

export interface SegmentedOption<T extends string> {
	value: T;
	label: ReactNode;
	/** 选项右侧的计数，使用等宽数字 */
	count?: number;
}

export interface SegmentedProps<T extends string> {
	options: SegmentedOption<T>[];
	value: T;
	onChange: (next: T) => void;
	ariaLabel: string;
	size?: "sm" | "md";
	/** 等分铺满容器宽度 */
	fill?: boolean;
	/** 胶囊圆角外形 */
	pill?: boolean;
	className?: string;
}

/**
 * 分段切换：白色滑块按实际按钮位置与宽度弹性滑动。
 * 选项宽度只由自身内容决定、与选中态无关，切换时不会引起布局抖动。
 */
export function Segmented<T extends string>({
	options,
	value,
	onChange,
	ariaLabel,
	size = "md",
	fill = false,
	pill = false,
	className,
}: SegmentedProps<T>) {
	const refs = useRef<Record<string, HTMLButtonElement | null>>({});
	const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 选项文本变化时需要重新测量
	useLayoutEffect(() => {
		const el = refs.current[value];
		if (!el) {
			setThumb(null);
			return;
		}
		const measure = () => setThumb({ x: el.offsetLeft, w: el.offsetWidth });
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, [value, options]);

	const h = size === "sm" ? "h-[26px] text-[12.5px]" : "h-[30px] text-[13.5px]";
	const radius = pill ? "rounded-full" : "rounded-lg";

	return (
		<div
			role="tablist"
			aria-label={ariaLabel}
			className={cn(
				"relative inline-flex bg-paper-2 p-[3px]",
				pill ? "rounded-full" : "rounded-[11px]",
				fill && "flex w-full",
				className,
			)}
		>
			{thumb && (
				<span
					aria-hidden="true"
					className={cn(
						"absolute top-[3px] left-0 bg-white shadow-[0_1px_3px_rgba(15,27,45,0.1)]",
						radius,
						size === "sm" ? "h-[26px]" : "h-[30px]",
					)}
					style={{
						transform: `translateX(${thumb.x}px)`,
						width: thumb.w,
						transition:
							"transform 0.38s var(--ease-spring), width 0.38s var(--ease-spring)",
					}}
				/>
			)}
			{options.map((opt) => {
				const on = opt.value === value;
				return (
					<button
						key={opt.value}
						ref={(el) => {
							refs.current[opt.value] = el;
						}}
						type="button"
						role="tab"
						aria-selected={on}
						onClick={() => onChange(opt.value)}
						className={cn(
							"relative z-[1] inline-flex items-center justify-center gap-1.5 px-3.5 font-medium whitespace-nowrap outline-none transition-colors focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
							radius,
							h,
							fill && "flex-1",
							on ? "text-foreground" : "text-muted hover:text-foreground",
						)}
					>
						{opt.label}
						{opt.count !== undefined && (
							<span className="num text-xs text-muted">{opt.count}</span>
						)}
					</button>
				);
			})}
		</div>
	);
}
