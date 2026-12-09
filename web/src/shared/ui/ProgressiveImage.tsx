import { cn } from "@shared/lib/cn";
import { type CSSProperties, useState } from "react";

const preloaded = new Set<string>();

/** 预取原图，切到下一题时可直接显示；重复地址只请求一次。 */
export function preloadImages(urls: string[]) {
	for (const url of urls) {
		if (!url || preloaded.has(url)) continue;
		preloaded.add(url);
		const img = new Image();
		img.decoding = "async";
		img.src = url;
	}
}

export interface ProgressiveImageProps {
	src: string;
	/** 小图地址：原图到达前先显示它的模糊版 */
	thumbSrc?: string;
	alt: string;
	fit?: "cover" | "contain";
	/** 容器类名（决定尺寸与定位，需含 relative 或 absolute；缺省为 relative） */
	className?: string;
	/** 两层图片共用的样式（取景、缩放、旋转） */
	imgStyle?: CSSProperties;
	/** 原图未到时显示进度条与「原图加载中」 */
	status?: boolean;
}

/**
 * 渐进加载：先显示缩略图的模糊版，原图解码后淡入。原图元素按地址重建（key），
 * 换图时绝不残留上一张；尺寸由容器决定，加载前后不跳动。
 */
export function ProgressiveImage({
	src,
	thumbSrc,
	alt,
	fit = "cover",
	className,
	imgStyle,
	status = false,
}: ProgressiveImageProps) {
	const [loaded, setLoaded] = useState<string | null>(null);
	const ready = loaded === src;
	const fitCls = fit === "cover" ? "object-cover" : "object-contain";
	return (
		<div className={cn("overflow-hidden", className ?? "relative")}>
			{thumbSrc && thumbSrc !== src && (
				<img
					src={thumbSrc}
					alt=""
					aria-hidden="true"
					draggable={false}
					className={cn(
						"absolute inset-0 size-full transition-opacity duration-300",
						fitCls,
						ready ? "opacity-0" : "opacity-100 blur-[10px] saturate-[0.85]",
					)}
					style={imgStyle}
				/>
			)}
			<img
				key={src}
				src={src}
				alt={alt}
				decoding="async"
				draggable={false}
				onLoad={() => {
					preloaded.add(src);
					setLoaded(src);
				}}
				className={cn(
					"absolute inset-0 size-full transition-opacity duration-300",
					fitCls,
					ready ? "opacity-100" : "opacity-0",
				)}
				style={imgStyle}
			/>
			{status && !ready && (
				<>
					<span
						aria-hidden="true"
						className="absolute inset-x-0 top-0 z-[3] h-[3px] overflow-hidden bg-white/20"
					>
						<span className="lg-indeterminate absolute inset-y-0 w-[30%] bg-white" />
					</span>
					<span
						role="status"
						className="pointer-events-none absolute bottom-3 left-3 z-[3] flex h-[26px] items-center gap-1.5 rounded-full bg-[rgba(15,27,45,0.62)] px-2.5 text-xs text-white"
					>
						<span className="size-3 animate-spin rounded-full border-2 border-white/35 border-t-white" />
						原图加载中
					</span>
				</>
			)}
		</div>
	);
}
