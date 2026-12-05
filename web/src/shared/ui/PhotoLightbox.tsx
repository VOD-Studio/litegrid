import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect } from "react";

export interface LightboxImage {
	url: string;
	alt?: string;
}

export interface PhotoLightboxProps {
	/** 待预览的图片列表 */
	images: LightboxImage[];
	/** 当前打开的图片下标；null 表示关闭 */
	index: number | null;
	/** 切换下标或关闭回调 */
	onChange: (nextIndex: number | null) => void;
}

/**
 * 全屏图片灯箱预览器，支持键盘左右切换与移动端大触控区关闭。
 */
export function PhotoLightbox({ images, index, onChange }: PhotoLightboxProps) {
	useEffect(() => {
		if (index === null) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") onChange(null);
			if (e.key === "ArrowLeft" && index > 0) onChange(index - 1);
			if (e.key === "ArrowRight" && index < images.length - 1) onChange(index + 1);
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [images.length, index, onChange]);

	if (index === null || !images[index]) return null;
	const current = images[index];

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-xs"
			onClick={() => onChange(null)}
			role="dialog"
			aria-modal="true"
			aria-label="图片大图预览"
		>
			<div className="absolute top-4 right-4 left-4 flex items-center justify-between text-white">
				<span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
					{index + 1} / {images.length}
				</span>
				<button
					type="button"
					onClick={() => onChange(null)}
					className="flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
					aria-label="关闭预览"
				>
					<X className="size-5" />
				</button>
			</div>

			{index > 0 && (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onChange(index - 1);
					}}
					className="absolute left-3 flex size-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
					aria-label="上一张"
				>
					<ChevronLeft className="size-6" />
				</button>
			)}

			<img
				src={current.url}
				alt={current.alt ?? "照片预览"}
				className="max-h-[85dvh] max-w-[92vw] rounded-lg object-contain select-none"
				onClick={(e) => e.stopPropagation()}
			/>

			{index < images.length - 1 && (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onChange(index + 1);
					}}
					className="absolute right-3 flex size-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
					aria-label="下一张"
				>
					<ChevronRight className="size-6" />
				</button>
			)}
		</div>
	);
}
