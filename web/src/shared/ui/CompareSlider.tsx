import { ChevronsLeftRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface CompareSliderProps {
	beforeUrl: string;
	afterUrl: string;
	beforeLabel?: string;
	afterLabel?: string;
	/** 变化时重新播放一次「扫一下」的提示动画 */
	sweepKey?: string;
	onOpenBefore?: () => void;
	onOpenAfter?: () => void;
}

/**
 * 前后对比：两张图叠放，右侧图按分割线裁切；拖动分割线（或键盘左右键）对比。
 * 切换对象时分割线从右往中间扫一次，提示可以拖动。
 */
export function CompareSlider({
	beforeUrl,
	afterUrl,
	beforeLabel = "整改前",
	afterLabel = "整改后",
	sweepKey,
	onOpenBefore,
	onOpenAfter,
}: CompareSliderProps) {
	const [pos, setPos] = useState(50);
	const raf = useRef(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: sweepKey 变化即重播提示动画
	useEffect(() => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setPos(50);
			return;
		}
		const start = performance.now();
		const tick = (now: number) => {
			const t = Math.min(1, (now - start) / 700);
			const e = 1 - (1 - t) ** 3;
			setPos(84 - 34 * e);
			if (t < 1) raf.current = requestAnimationFrame(tick);
		};
		raf.current = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf.current);
	}, [sweepKey]);

	return (
		<div className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-ink select-none">
			<img
				src={beforeUrl}
				alt={beforeLabel}
				className="absolute inset-0 size-full object-cover"
			/>
			<img
				src={afterUrl}
				alt={afterLabel}
				className="absolute inset-0 size-full object-cover"
				style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
			/>
			<button
				type="button"
				onClick={onOpenBefore}
				className="absolute top-3 left-3 z-[2] flex h-6 items-center rounded-full bg-[rgba(20,20,19,0.55)] px-2.5 text-xs font-medium text-ivory backdrop-blur-md"
			>
				{beforeLabel}
			</button>
			<button
				type="button"
				onClick={onOpenAfter}
				className="absolute top-3 right-3 z-[2] flex h-6 items-center rounded-full bg-[rgba(193,95,60,0.88)] px-2.5 text-xs font-medium text-white"
			>
				{afterLabel}
			</button>
			<span
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0 z-[1] w-0.5 -translate-x-1/2 bg-ivory"
				style={{ left: `${pos}%` }}
			>
				<span className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-ivory text-clay-strong shadow-[var(--shadow-soft)] transition-transform duration-200 group-hover:scale-110">
					<ChevronsLeftRight className="size-[18px]" />
				</span>
			</span>
			<input
				type="range"
				min={0}
				max={100}
				step={0.5}
				value={pos}
				onChange={(e) => {
					cancelAnimationFrame(raf.current);
					setPos(Number(e.target.value));
				}}
				aria-label={`拖动对比${beforeLabel}与${afterLabel}`}
				className="absolute inset-0 m-0 size-full cursor-ew-resize opacity-0"
			/>
		</div>
	);
}
