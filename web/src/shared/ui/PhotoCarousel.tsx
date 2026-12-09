import { cn } from "@shared/lib/cn";
import { useRef, useState } from "react";
import { ProgressiveImage } from "./ProgressiveImage";

export interface PhotoCarouselProps {
	photos: Array<{ thumbUrl: string; fullUrl: string }>;
	label: string;
	/** 点击某张时打开大图 */
	onOpen?: (index: number) => void;
	className?: string;
}

/**
 * 横向滑动的照片轮播：按页吸附，左上角标签、右上角页码，下方圆点指示当前页；原图到达前先显示模糊缩略图。
 * 只有一张时退化为单图，不显示页码与圆点。
 */
export function PhotoCarousel({ photos, label, onOpen, className }: PhotoCarouselProps) {
	const [index, setIndex] = useState(0);
	const ref = useRef<HTMLDivElement>(null);
	const multi = photos.length > 1;

	if (!photos.length) return null;

	return (
		<div className={className}>
			<div className="relative">
				<div
					ref={ref}
					onScroll={(e) => {
						const el = e.currentTarget;
						const k = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
						if (k !== index) setIndex(k);
					}}
					className="flex snap-x snap-mandatory overflow-x-auto rounded-[18px] bg-mist [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
				>
					{photos.map((p, i) => (
						<button
							key={p.fullUrl}
							type="button"
							onClick={() => onOpen?.(i)}
							aria-label={`查看${label}第 ${i + 1} 张`}
							className="block aspect-[4/3] w-full shrink-0 snap-start overflow-hidden"
						>
							<ProgressiveImage
								src={p.fullUrl}
								thumbSrc={p.thumbUrl}
								alt=""
								className="relative size-full"
								status={i === index}
							/>
						</button>
					))}
				</div>
				<span className="pointer-events-none absolute top-3 left-3 flex h-[26px] items-center rounded-full bg-[rgba(15,27,45,0.5)] px-3 text-[12.5px] font-medium text-paper backdrop-blur-md">
					{label}
				</span>
				{multi && (
					<span className="num pointer-events-none absolute top-3 right-3 flex h-[26px] items-center rounded-full bg-[rgba(15,27,45,0.5)] px-3 text-[12.5px] text-paper backdrop-blur-md">
						{index + 1} / {photos.length}
					</span>
				)}
			</div>
			{multi && (
				<div className="mt-2.5 flex justify-center gap-1.5" aria-hidden="true">
					{photos.map((p, i) => (
						<span
							key={p.fullUrl}
							className={cn(
								"h-1.5 rounded-full transition-all duration-300",
								i === index ? "w-[18px] bg-brand" : "w-1.5 bg-[#c9d0da]",
							)}
						/>
					))}
				</div>
			)}
		</div>
	);
}
