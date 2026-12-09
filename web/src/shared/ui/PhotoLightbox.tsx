import { cn } from "@shared/lib/cn";
import { ChevronLeft, ChevronRight, Download, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { CompareSlider } from "./CompareSlider";
import { ProgressiveImage } from "./ProgressiveImage";
import { ThumbStrip } from "./ThumbStrip";

export interface LightboxPhoto {
	thumbUrl: string;
	fullUrl: string;
}

export interface LightboxGroup {
	/** 组名，例如「整改前」「整改后」 */
	label: string;
	photos: LightboxPhoto[];
}

export interface LightboxTarget {
	group: number;
	index: number;
	/** compare 需要至少两组且前两组都有照片 */
	mode?: "single" | "compare";
}

export interface PhotoLightboxProps {
	groups: LightboxGroup[];
	/** 当前打开的照片；null 表示关闭 */
	target: LightboxTarget | null;
	onTargetChange: (next: LightboxTarget | null) => void;
	/** 顶栏标题（问题名） */
	title?: string;
}

const ZOOMS = [1, 1.5, 2, 3, 4];

/**
 * 灯箱（对应 violet ImagePreview）：多组照片连成一条序列，← → 跨组切换，Esc 关闭并把焦点还给触发元素；
 * 两组时可切「前后对比」。支持缩放、旋转、下载原图、移动端轻扫；原图未到先显示模糊缩略图。
 */
export function PhotoLightbox({ groups, target, onTargetChange, title }: PhotoLightboxProps) {
	const seq = useMemo(
		() =>
			groups.flatMap((g, gi) => g.photos.map((p, i) => ({ group: gi, index: i, photo: p }))),
		[groups],
	);
	const canCompare =
		groups.length >= 2 && groups[0].photos.length > 0 && groups[1].photos.length > 0;
	const open = target !== null && seq.length > 0;
	const mode = canCompare && target?.mode === "compare" ? "compare" : "single";
	const pos = open
		? Math.max(
				0,
				seq.findIndex((s) => s.group === target.group && s.index === target.index),
			)
		: 0;
	const cur = seq[pos];

	const [zoom, setZoom] = useState(1);
	const [rot, setRot] = useState(0);
	const [pair, setPair] = useState({ before: 0, after: 0 });
	const closeBtn = useRef<HTMLButtonElement>(null);
	const restoreTo = useRef<HTMLElement | null>(null);
	const swipe = useRef<{ x: number; id: number } | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 换一张图就复位缩放与旋转
	useEffect(() => {
		setZoom(1);
		setRot(0);
	}, [cur?.photo.fullUrl]);

	// 打开时记住触发元素并锁住页面滚动；关闭时把焦点还回去
	useEffect(() => {
		if (!open) return;
		restoreTo.current = document.activeElement as HTMLElement | null;
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		closeBtn.current?.focus();
		return () => {
			document.body.style.overflow = prevOverflow;
			restoreTo.current?.focus?.();
		};
	}, [open]);

	const go = (d: number) => {
		if (!open || seq.length < 2) return;
		const next = seq[(pos + d + seq.length) % seq.length];
		onTargetChange({ group: next.group, index: next.index, mode: "single" });
	};

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onTargetChange(null);
			else if (e.key === "ArrowLeft" && mode === "single") go(-1);
			else if (e.key === "ArrowRight" && mode === "single") go(1);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	if (!open || !cur) return null;

	const onPointerDown = (e: ReactPointerEvent) => {
		if (zoom === 1 && mode === "single") swipe.current = { x: e.clientX, id: e.pointerId };
	};
	const onPointerUp = (e: ReactPointerEvent) => {
		const s = swipe.current;
		swipe.current = null;
		if (!s || s.id !== e.pointerId) return;
		const dx = e.clientX - s.x;
		if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
	};

	const groupOf = groups[cur.group];
	const counter =
		mode === "compare"
			? "拖动中线对比 · 下方缩略图换对比的照片"
			: `${groupOf.label} ${cur.index + 1} / ${groupOf.photos.length}${seq.length > 1 ? " · ← → 切换" : ""} · Esc 关闭`;
	const iconBtn =
		"flex size-9 items-center justify-center rounded-[10px] text-white/80 outline-none transition-colors hover:bg-white/12 hover:text-white focus-visible:shadow-[inset_0_0_0_2px_#fff] disabled:opacity-35";

	return createPortal(
		<div
			role="dialog"
			aria-modal="true"
			aria-label={title ? `查看照片：${title}` : "查看照片"}
			className="lg-overlay fixed inset-0 z-[80] flex flex-col bg-[rgba(10,18,32,0.94)] backdrop-blur-[20px]"
		>
			<div className="flex h-16 shrink-0 items-center gap-3 pr-3 pl-5 text-white md:pl-7">
				<div className="min-w-0 flex-1">
					{title && <div className="truncate font-medium">{title}</div>}
					<div className="num mt-0.5 truncate text-[12.5px] text-white/60">{counter}</div>
				</div>
				{canCompare && (
					<div
						className="hidden rounded-[11px] bg-white/10 p-[3px] sm:flex"
						role="tablist"
						aria-label="查看方式"
					>
						{(["single", "compare"] as const).map((m) => (
							<button
								key={m}
								type="button"
								role="tab"
								aria-selected={mode === m}
								onClick={() => {
									if (m === "compare") setPair({ before: 0, after: 0 });
									onTargetChange({ group: cur.group, index: cur.index, mode: m });
								}}
								className={cn(
									"h-[30px] rounded-lg px-3 text-[13px] font-medium transition-colors",
									mode === m
										? "bg-white text-ink"
										: "text-white/70 hover:text-white",
								)}
							>
								{m === "single" ? "单张查看" : "前后对比"}
							</button>
						))}
					</div>
				)}
				<div className="flex flex-1 items-center justify-end gap-0.5">
					{mode === "single" && (
						<>
							<button
								type="button"
								aria-label="缩小"
								disabled={zoom <= ZOOMS[0]}
								onClick={() =>
									setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])
								}
								className={iconBtn}
							>
								<ZoomOut className="size-[18px]" />
							</button>
							<span className="num hidden w-12 text-center text-[13px] text-white/80 sm:block">
								{Math.round(zoom * 100)}%
							</span>
							<button
								type="button"
								aria-label="放大"
								disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
								onClick={() =>
									setZoom(
										(z) =>
											ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)],
									)
								}
								className={iconBtn}
							>
								<ZoomIn className="size-[18px]" />
							</button>
							<button
								type="button"
								aria-label="旋转"
								onClick={() => setRot((r) => r + 90)}
								className={iconBtn}
							>
								<RotateCw className="size-[18px]" />
							</button>
							<a
								href={cur.photo.fullUrl}
								download
								aria-label="下载原图"
								className={iconBtn}
							>
								<Download className="size-[18px]" />
							</a>
						</>
					)}
					<span className="mx-1.5 h-[18px] w-px bg-white/18" />
					<button
						ref={closeBtn}
						type="button"
						aria-label="关闭"
						onClick={() => onTargetChange(null)}
						className={iconBtn}
					>
						<X className="size-[18px]" />
					</button>
				</div>
			</div>

			<div
				className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-4 md:px-20"
				onPointerDown={onPointerDown}
				onPointerUp={onPointerUp}
			>
				{mode === "single" ? (
					<ProgressiveImage
						src={cur.photo.fullUrl}
						thumbSrc={cur.photo.thumbUrl}
						alt={`${groupOf.label}第 ${cur.index + 1} 张`}
						fit="contain"
						status
						className="relative size-full max-h-full max-w-[1100px]"
						imgStyle={{
							transform: `scale(${zoom}) rotate(${rot}deg)`,
							transition: "transform 0.3s cubic-bezier(0.2,1,0.3,1)",
						}}
					/>
				) : (
					<CompareSlider
						before={
							groups[0].photos[Math.min(pair.before, groups[0].photos.length - 1)]
						}
						after={groups[1].photos[Math.min(pair.after, groups[1].photos.length - 1)]}
						beforeLabel={groups[0].label}
						afterLabel={groups[1].label}
						className="aspect-[4/3] max-h-full w-full max-w-[1000px] rounded-[10px]"
					/>
				)}
				{mode === "single" && seq.length > 1 && (
					<>
						<button
							type="button"
							aria-label="上一张"
							onClick={() => go(-1)}
							className="absolute left-3 hidden size-12 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/22 md:left-6 md:flex"
						>
							<ChevronLeft className="size-5" />
						</button>
						<button
							type="button"
							aria-label="下一张"
							onClick={() => go(1)}
							className="absolute right-3 hidden size-12 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/22 md:right-6 md:flex"
						>
							<ChevronRight className="size-5" />
						</button>
					</>
				)}
			</div>

			{seq.length > 1 && (
				<div className="mx-auto mt-3.5 mb-[max(1.25rem,env(safe-area-inset-bottom))] flex max-w-[calc(100%-2rem)] items-center gap-2 overflow-x-auto rounded-[14px] bg-white/8 px-2 py-1.5 [scrollbar-width:none]">
					{groups.map((g, gi) =>
						g.photos.length ? (
							<ThumbStrip
								key={gi}
								label={groups.length > 1 ? g.label : undefined}
								photos={g.photos}
								tone="dark"
								active={
									mode === "compare"
										? gi === 0
											? pair.before
											: gi === 1
												? pair.after
												: null
										: cur.group === gi
											? cur.index
											: null
								}
								onSelect={(i) => {
									if (mode === "compare" && gi < 2) {
										setPair((p) =>
											gi === 0 ? { ...p, before: i } : { ...p, after: i },
										);
									} else {
										onTargetChange({ group: gi, index: i, mode: "single" });
									}
								}}
								itemLabel={(i) => `${g.label}第 ${i + 1} 张`}
							/>
						) : null,
					)}
				</div>
			)}
		</div>,
		document.body,
	);
}
