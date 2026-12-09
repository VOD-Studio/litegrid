import { cn } from "@shared/lib/cn";
import { ChevronsLeftRight, Maximize2 } from "lucide-react";
import { useState } from "react";
import { ProgressiveImage } from "./ProgressiveImage";

export interface ComparePhoto {
	thumbUrl: string;
	fullUrl: string;
}

export interface CompareSliderProps {
	before: ComparePhoto;
	after: ComparePhoto;
	beforeLabel?: string;
	afterLabel?: string;
	/** slide：叠放拖动中线；side：左右并排 */
	mode?: "slide" | "side";
	/** 容器尺寸类名，默认 4:3 */
	className?: string;
	/** 右下角「灯箱查看」 */
	onExpand?: () => void;
}

const chip =
	"pointer-events-none absolute top-3 z-[2] flex h-6 items-center rounded-full px-2.5 text-xs font-medium text-white backdrop-blur-md";

/**
 * 整改前后对比。换图时中线停在用户拖到的位置、不做扫动；两层都先显示模糊缩略图，原图到了再清晰。
 */
export function CompareSlider({
	before,
	after,
	beforeLabel = "整改前",
	afterLabel = "整改后",
	mode = "slide",
	className = "aspect-[4/3]",
	onExpand,
}: CompareSliderProps) {
	const [pos, setPos] = useState(50);

	return (
		<div
			className={cn(
				"group relative overflow-hidden rounded-xl bg-ink select-none",
				className,
			)}
		>
			{mode === "slide" ? (
				<>
					{/* 加载提示放在左下角，挂在始终可见的整改前一层上（整改后一层左侧被中线裁掉） */}
					<ProgressiveImage
						src={before.fullUrl}
						thumbSrc={before.thumbUrl}
						alt={beforeLabel}
						className="absolute inset-0"
						status
					/>
					<div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
						<ProgressiveImage
							src={after.fullUrl}
							thumbSrc={after.thumbUrl}
							alt={afterLabel}
							className="absolute inset-0"
						/>
					</div>
					<span className={cn(chip, "left-3 bg-[rgba(15,27,45,0.55)]")}>
						{beforeLabel}
					</span>
					<span className={cn(chip, "right-3 bg-[rgba(31,91,216,0.9)]")}>
						{afterLabel}
					</span>
					<span
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 z-[1] w-0.5 -translate-x-1/2 bg-white"
						style={{ left: `${pos}%` }}
					>
						<span className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-brand shadow-[0_4px_24px_rgb(0_0_0/0.08)]">
							<ChevronsLeftRight className="size-[18px]" />
						</span>
					</span>
					<input
						type="range"
						min={0}
						max={100}
						step={0.5}
						value={pos}
						onChange={(e) => setPos(Number(e.target.value))}
						aria-label={`拖动对比${beforeLabel}与${afterLabel}`}
						className="absolute inset-0 z-[1] m-0 size-full cursor-ew-resize opacity-0"
					/>
				</>
			) : (
				<div className="grid size-full grid-cols-2 gap-1">
					<div className="relative">
						<ProgressiveImage
							src={before.fullUrl}
							thumbSrc={before.thumbUrl}
							alt={beforeLabel}
							className="absolute inset-0"
							status
						/>
						<span className={cn(chip, "left-3 bg-[rgba(15,27,45,0.55)]")}>
							{beforeLabel}
						</span>
					</div>
					<div className="relative">
						<ProgressiveImage
							src={after.fullUrl}
							thumbSrc={after.thumbUrl}
							alt={afterLabel}
							className="absolute inset-0"
							status
						/>
						<span className={cn(chip, "left-3 bg-[rgba(31,91,216,0.9)]")}>
							{afterLabel}
						</span>
					</div>
				</div>
			)}
			{onExpand && (
				<button
					type="button"
					onClick={onExpand}
					className="absolute right-3 bottom-3 z-[3] flex h-8 items-center gap-1.5 rounded-full bg-white/95 px-3 text-[12.5px] font-medium text-ink shadow-[0_4px_24px_rgb(0_0_0/0.08)] outline-none hover:bg-white focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]"
				>
					<Maximize2 className="size-3.5" />
					灯箱查看
				</button>
			)}
		</div>
	);
}
