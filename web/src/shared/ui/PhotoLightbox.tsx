import { cn } from "@shared/lib/cn";
import {
	ChevronLeft,
	ChevronRight,
	FlipHorizontal,
	FlipVertical,
	List,
	RefreshCcw,
	RotateCcw,
	RotateCw,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import {
	Fragment,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { CompareSlider } from "./CompareSlider";
import { Segmented } from "./Segmented";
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
	/** 弹窗可访问名称（通常为问题名） */
	title?: string;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const SCALE_STEP = 0.5;
const WHEEL_ZOOM_SENSITIVITY = 0.002;

interface Gesture {
	pointerId: number;
	startX: number;
	startY: number;
	originX: number;
	originY: number;
	mode: "pending" | "swipe" | "pan" | "vertical";
}

function clampScale(next: number) {
	return Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
}

function measureViewport() {
	return { width: window.innerWidth, height: window.innerHeight };
}

interface LightboxImageStageProps {
	src: string;
	thumbnail?: string;
	alt: string;
	scale: number;
	rotate: number;
	flipX: boolean;
	flipY: boolean;
	resetKey: number;
	canSwipe: boolean;
	onLoad: () => void;
	onReset: () => void;
	onWheelDelta: (deltaY: number) => void;
	onSwipeLeft: () => void;
	onSwipeRight: () => void;
}

/**
 * 单图查看画布（对齐 violet ImagePreviewImage）：
 * 按原图或缩略图比例预留 90% 视口盒，支持滚轮缩放、放大拖动、轻扫切图、双击重置与点空白关闭。
 */
function LightboxImageStage({
	src,
	thumbnail,
	alt,
	scale,
	rotate,
	flipX,
	flipY,
	resetKey,
	canSwipe,
	onLoad,
	onReset,
	onWheelDelta,
	onSwipeLeft,
	onSwipeRight,
}: LightboxImageStageProps) {
	const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
	const [thumbRatio, setThumbRatio] = useState<number | null>(null);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);
	const [viewport, setViewport] = useState(measureViewport);
	const [offset, setOffset] = useState({ x: 0, y: 0 });
	const [dragging, setDragging] = useState(false);

	const imgRef = useRef<HTMLImageElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const decodingRef = useRef<HTMLImageElement | null>(null);
	const gestureRef = useRef<Gesture | null>(null);
	const offsetRef = useRef(offset);
	offsetRef.current = offset;
	const draggedRef = useRef(false);
	const imagePressedRef = useRef(false);
	const hasThumb = Boolean(thumbnail && thumbnail !== src);

	useEffect(() => {
		const probe = new Image();
		probe.decoding = "async";
		const report = () => {
			if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
				setNaturalSize({ w: probe.naturalWidth, h: probe.naturalHeight });
			}
		};
		probe.onload = report;
		probe.onerror = () => setFailed(true);
		probe.src = src;
		if (probe.complete) report();
		return () => {
			probe.onload = null;
			probe.onerror = null;
		};
	}, [src]);

	useEffect(() => {
		if (!hasThumb || !thumbnail) return;
		const probe = new Image();
		const report = () => {
			if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
				setThumbRatio(probe.naturalWidth / probe.naturalHeight);
			}
		};
		probe.onload = report;
		probe.src = thumbnail;
		if (probe.complete) report();
		return () => {
			probe.onload = null;
		};
	}, [hasThumb, thumbnail]);

	useEffect(() => {
		const onResize = () => setViewport(measureViewport());
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const unit =
				event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
			onWheelDelta(event.deltaY * unit);
		};
		stage.addEventListener("wheel", onWheel, { passive: false });
		return () => stage.removeEventListener("wheel", onWheel);
	}, [onWheelDelta]);

	const sizingBasis =
		naturalSize ?? (thumbRatio && Number.isFinite(thumbRatio) ? { w: thumbRatio, h: 1 } : null);
	const fit = sizingBasis
		? Math.min(
				naturalSize ? 1 : Number.POSITIVE_INFINITY,
				(viewport.width * 0.9) / sizingBasis.w,
				(viewport.height * 0.9) / sizingBasis.h,
			)
		: 1;
	const box = sizingBasis ? { width: sizingBasis.w * fit, height: sizingBasis.h * fit } : null;

	const clampOffset = useCallback(
		(raw: { x: number; y: number }) => {
			const radians = (rotate * Math.PI) / 180;
			const width = (box?.width ?? 0) * scale;
			const height = (box?.height ?? 0) * scale;
			const rotatedW =
				Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
			const rotatedH =
				Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
			const maxX = Math.max(0, (rotatedW - viewport.width) / 2);
			const maxY = Math.max(0, (rotatedH - viewport.height) / 2);
			return {
				x: Math.max(-maxX, Math.min(maxX, raw.x)),
				y: Math.max(-maxY, Math.min(maxY, raw.y)),
			};
		},
		[box?.width, box?.height, scale, rotate, viewport.width, viewport.height],
	);

	// 缩放或旋转收窄边界时自动回弹到合法范围内
	useEffect(() => {
		if (gestureRef.current) return;
		setOffset((prev) => {
			const clamped = clampOffset(prev);
			return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
		});
	}, [clampOffset]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 点击重置或双击图片时回正位移
	useEffect(() => {
		gestureRef.current = null;
		setDragging(false);
		setOffset({ x: 0, y: 0 });
	}, [resetKey]);

	const handleImageLoad = useCallback(() => {
		const image = imgRef.current;
		if (!image || decodingRef.current === image) return;
		decodingRef.current = image;
		if (image.naturalWidth > 0 && image.naturalHeight > 0) {
			setNaturalSize({ w: image.naturalWidth, h: image.naturalHeight });
		}
		const report = () => {
			if (imgRef.current !== image) return;
			setReady(true);
			onLoad();
		};
		if (image.decode) image.decode().then(report, report);
		else report();
	}, [onLoad]);

	useEffect(() => {
		const image = imgRef.current;
		if (!ready && image?.complete && image.naturalWidth > 0) handleImageLoad();
	}, [ready, handleImageLoad]);

	const cancelGesture = () => {
		if (!gestureRef.current) return;
		gestureRef.current = null;
		setDragging(false);
		setOffset((prev) => clampOffset(prev));
	};

	const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		if (!event.isPrimary) {
			draggedRef.current = true;
			cancelGesture();
			return;
		}
		draggedRef.current = false;
		imagePressedRef.current =
			event.target instanceof Element &&
			Boolean(event.target.closest("[data-preview-frame]"));
		gestureRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			originX: offsetRef.current.x,
			originY: offsetRef.current.y,
			mode: scale > 1 ? "pan" : "pending",
		};
		event.currentTarget.setPointerCapture?.(event.pointerId);
	};

	const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = gestureRef.current;
		if (!current || current.pointerId !== event.pointerId) return;
		const dx = event.clientX - current.startX;
		const dy = event.clientY - current.startY;
		if (Math.max(Math.abs(dx), Math.abs(dy)) < 8 && !draggedRef.current) return;
		draggedRef.current = true;
		if (current.mode === "pending") {
			current.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? "swipe" : "vertical";
		}
		if (current.mode === "pan") {
			setDragging(true);
			setOffset({ x: current.originX + dx, y: current.originY + dy });
		} else if (current.mode === "swipe" && canSwipe) {
			setDragging(true);
			setOffset({ x: dx, y: 0 });
		}
	};

	const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = gestureRef.current;
		if (!current || current.pointerId !== event.pointerId) return;
		gestureRef.current = null;
		setDragging(false);
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		const dx = event.clientX - current.startX;
		const threshold = Math.min(80, viewport.width * 0.15);
		if (current.mode === "swipe" && canSwipe && Math.abs(dx) >= threshold) {
			setOffset({ x: 0, y: 0 });
			if (dx < 0) onSwipeLeft();
			else onSwipeRight();
			return;
		}
		setOffset((prev) => clampOffset(prev));
	};

	const scaleX = flipX ? -scale : scale;
	const scaleY = flipY ? -scale : scale;
	const imageTransform = `scale(${scaleX}, ${scaleY}) rotate(${rotate}deg)`;

	return (
		<div
			ref={stageRef}
			className="absolute inset-0 touch-none"
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={cancelGesture}
			onLostPointerCapture={cancelGesture}
			onClick={(event) => {
				if (
					draggedRef.current ||
					imagePressedRef.current ||
					(event.target instanceof Element &&
						event.target.closest("[data-preview-frame]"))
				) {
					event.stopPropagation();
				}
				draggedRef.current = false;
			}}
			onDoubleClick={(event) => {
				if (
					imagePressedRef.current ||
					(event.target instanceof Element &&
						event.target.closest("[data-preview-frame]"))
				) {
					onReset();
				}
			}}
		>
			<div
				className="absolute inset-0 flex items-center justify-center"
				style={{
					transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
					transition: dragging ? "none" : "transform 0.2s ease-out",
				}}
			>
				<div
					data-preview-frame
					className="relative shrink-0"
					style={box ? { width: box.width, height: box.height } : undefined}
				>
					<img
						ref={imgRef}
						src={src}
						alt={alt}
						onLoad={handleImageLoad}
						onError={() => setFailed(true)}
						decoding="async"
						draggable={false}
						className={cn(
							"rounded-[4px] object-contain shadow-[var(--shadow-soft)] select-none",
							box
								? "absolute inset-0 size-full"
								: hasThumb && !ready
									? "absolute inset-0 size-full"
									: "max-h-[90vh] max-w-[90vw]",
							ready ? "opacity-100" : "opacity-0",
						)}
						style={{
							transform: imageTransform,
							transition: "transform 0.2s ease-out, opacity 0.15s ease-out",
							cursor: dragging ? "grabbing" : "grab",
						}}
					/>
					{hasThumb && !ready && thumbnail && (
						<img
							src={thumbnail}
							alt=""
							aria-hidden="true"
							draggable={false}
							className={cn(
								"pointer-events-none rounded-[4px] object-contain shadow-[var(--shadow-soft)] select-none",
								box
									? "absolute inset-0 size-full"
									: "relative max-h-[90vh] max-w-[90vw]",
							)}
						/>
					)}
				</div>
			</div>

			{failed ? (
				<div
					role="alert"
					className="pointer-events-none absolute inset-0 flex items-center justify-center text-foreground"
				>
					图片加载失败
				</div>
			) : !ready && !hasThumb ? (
				<div
					role="status"
					aria-label="正在加载图片"
					className="pointer-events-none absolute inset-0 flex items-center justify-center"
				>
					<div className="size-10 animate-spin rounded-full border-4 border-foreground/20 border-t-foreground" />
				</div>
			) : null}
		</div>
	);
}

/**
 * 全屏照片灯箱（设计对齐 violet ImagePreview）：纸色磨砂遮罩、顶栏图像变换与计数、
 * 桌面左右圆形翻页按钮、点击背景关闭与焦距陷阱；保留单张/前后对比切换与底部按组缩略条。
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

	const [scale, setScale] = useState(1);
	const [rotate, setRotate] = useState(0);
	const [flipX, setFlipX] = useState(false);
	const [flipY, setFlipY] = useState(false);
	const [resetKey, setResetKey] = useState(0);
	const [listVisible, setListVisible] = useState(true);
	const [loadedSource, setLoadedSource] = useState<string | null>(null);
	const [pair, setPair] = useState({ before: 0, after: 0 });

	const overlayRef = useRef<HTMLDivElement>(null);
	const restoreTo = useRef<HTMLElement | null>(null);
	const scaleRef = useRef(scale);
	scaleRef.current = scale;

	const updateScale = useCallback((next: number) => {
		const clamped = clampScale(next);
		scaleRef.current = clamped;
		setScale(clamped);
	}, []);

	const handleReset = useCallback(() => {
		updateScale(1);
		setRotate(0);
		setFlipX(false);
		setFlipY(false);
		setResetKey((prev) => prev + 1);
	}, [updateScale]);

	const handleZoomIn = useCallback(() => {
		updateScale(scaleRef.current + SCALE_STEP);
	}, [updateScale]);

	const handleZoomOut = useCallback(() => {
		updateScale(scaleRef.current - SCALE_STEP);
	}, [updateScale]);

	const handleWheel = useCallback(
		(delta: number) => {
			if (delta === 0) return;
			updateScale(scaleRef.current * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY));
		},
		[updateScale],
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 打开或换图时复位缩放、旋转与翻转
	useEffect(() => {
		if (!open) return;
		updateScale(1);
		setRotate(0);
		setFlipX(false);
		setFlipY(false);
	}, [open, cur?.photo.fullUrl, updateScale]);

	const prevOpenRef = useRef(false);
	useEffect(() => {
		if (open && !prevOpenRef.current) {
			setListVisible(true);
			if (mode === "compare" && cur) {
				setPair({
					before: cur.group === 0 ? cur.index : 0,
					after: cur.group === 1 ? cur.index : 0,
				});
			}
		}
		prevOpenRef.current = open;
	}, [open, mode, cur]);

	// 打开时记住触发元素并锁住页面滚动（补偿滚动条宽度避免页面抖动）；关闭时把焦点还回去
	useEffect(() => {
		if (!open) return;
		restoreTo.current =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const body = document.body;
		const prevOverflow = body.style.overflow;
		const prevPaddingRight = body.style.paddingRight;
		const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
		body.style.overflow = "hidden";
		if (scrollbarWidth > 0) {
			body.style.paddingRight = `${Number.parseFloat(getComputedStyle(body).paddingRight) + scrollbarWidth}px`;
		}
		overlayRef.current?.focus();
		return () => {
			body.style.overflow = prevOverflow;
			body.style.paddingRight = prevPaddingRight;
			restoreTo.current?.focus({ preventScroll: true });
		};
	}, [open]);

	// 当前原图解码完成后低优先级预取前后相邻原图
	useEffect(() => {
		if (!open || !cur || loadedSource !== cur.photo.fullUrl || seq.length < 2) return;
		const neighbors = new Set([
			seq[(pos + seq.length - 1) % seq.length].photo.fullUrl,
			seq[(pos + 1) % seq.length].photo.fullUrl,
		]);
		for (const url of neighbors) {
			if (url === loadedSource) continue;
			const image = new Image();
			image.decoding = "async";
			image.fetchPriority = "low";
			image.src = url;
		}
	}, [open, cur, loadedSource, seq, pos]);

	const go = useCallback(
		(delta: number) => {
			if (!open || seq.length < 2) return;
			const next = seq[(pos + delta + seq.length) % seq.length];
			onTargetChange({ group: next.group, index: next.index, mode: "single" });
		},
		[open, seq, pos, onTargetChange],
	);

	// 键盘快捷键与弹窗内 Tab 焦点循环
	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onTargetChange(null);
				return;
			}
			if (event.key === "Tab") {
				const overlay = overlayRef.current;
				if (!overlay) return;
				const focusables = Array.from(
					overlay.querySelectorAll<HTMLElement>(
						"button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])",
					),
				);
				if (focusables.length === 0) {
					event.preventDefault();
					overlay.focus();
					return;
				}
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				const active = document.activeElement;
				const outside = active === overlay || !overlay.contains(active);
				if (event.shiftKey && (active === first || outside)) {
					event.preventDefault();
					last.focus();
				} else if (!event.shiftKey && (active === last || outside)) {
					event.preventDefault();
					first.focus();
				}
				return;
			}
			if (mode !== "single") return;
			if (event.key === "ArrowLeft") {
				event.preventDefault();
				go(-1);
			} else if (event.key === "ArrowRight") {
				event.preventDefault();
				go(1);
			} else if (event.key === "+" || event.key === "=") {
				handleZoomIn();
			} else if (event.key === "-") {
				handleZoomOut();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, mode, go, handleZoomIn, handleZoomOut, onTargetChange]);

	if (!open || !cur) return null;

	const groupOf = groups[cur.group];
	const beforeIdx = groups[0]?.photos.length
		? Math.min(pair.before, groups[0].photos.length - 1)
		: 0;
	const afterIdx = groups[1]?.photos.length
		? Math.min(pair.after, groups[1].photos.length - 1)
		: 0;
	const nonEmptyGroups = groups
		.map((g, gi) => ({ group: g, index: gi }))
		.filter(({ group }) => group.photos.length > 0);

	const iconBtn =
		"inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] text-foreground outline-none transition-colors hover:bg-paper-2 focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] disabled:pointer-events-none disabled:opacity-35 sm:size-9";

	const counterText =
		mode === "compare"
			? `${groups[0].label} ${beforeIdx + 1}/${groups[0].photos.length} · ${groups[1].label} ${afterIdx + 1}/${groups[1].photos.length}`
			: groups.length > 1
				? `${groupOf.label} ${cur.index + 1} / ${groupOf.photos.length}`
				: `${cur.index + 1} / ${groupOf.photos.length}`;

	return createPortal(
		<div
			ref={overlayRef}
			role="dialog"
			aria-modal="true"
			aria-label={title ? `查看照片：${title}` : "查看照片"}
			tabIndex={-1}
			onClick={() => onTargetChange(null)}
			className="lg-lightbox-in fixed inset-0 z-[80] overflow-hidden outline-none"
		>
			{/* 纸色磨砂遮罩（对齐 violet bg-scrim-paper + backdrop-blur-scrim） */}
			<div
				aria-hidden="true"
				className="absolute inset-0 bg-[var(--scrim-paper)] backdrop-blur-[var(--scrim-blur)]"
			/>

			{/* 主画布：单张查看或前后对比 */}
			{mode === "single" ? (
				<LightboxImageStage
					key={`${cur.group}:${cur.index}:${cur.photo.fullUrl}`}
					src={cur.photo.fullUrl}
					thumbnail={cur.photo.thumbUrl}
					alt={`${groupOf.label}第 ${cur.index + 1} 张`}
					scale={scale}
					rotate={rotate}
					flipX={flipX}
					flipY={flipY}
					resetKey={resetKey}
					canSwipe={seq.length > 1}
					onLoad={() => setLoadedSource(cur.photo.fullUrl)}
					onReset={handleReset}
					onWheelDelta={handleWheel}
					onSwipeLeft={() => go(1)}
					onSwipeRight={() => go(-1)}
				/>
			) : (
				<div className="absolute inset-0 flex items-center justify-center px-4 sm:px-16">
					<div
						role="presentation"
						onClick={(e) => e.stopPropagation()}
						className="flex w-full max-w-[1000px] items-center justify-center"
					>
						<CompareSlider
							before={groups[0].photos[beforeIdx]}
							after={groups[1].photos[afterIdx]}
							beforeLabel={groups[0].label}
							afterLabel={groups[1].label}
							className="aspect-[4/3] max-h-[min(78vh,820px)] w-full rounded-xl shadow-[var(--shadow-soft)]"
						/>
					</div>
				</div>
			)}

			{/* 顶部工具栏（左：变换控制；中：单张/对比切换；右：缩略条开关、计数、关闭） */}
			<div className="pointer-events-none absolute inset-x-0 top-0 z-50 flex flex-wrap items-center justify-between gap-2 p-2 text-foreground sm:p-4">
				{mode === "single" ? (
					<div
						role="presentation"
						onClick={(e) => e.stopPropagation()}
						className="pointer-events-auto order-1 flex min-w-0 items-center gap-1 sm:gap-2"
					>
						<button
							type="button"
							aria-label="缩小"
							disabled={scale <= MIN_SCALE}
							onClick={handleZoomOut}
							className={iconBtn}
						>
							<ZoomOut className="size-4 sm:size-5" />
						</button>
						<span className="num min-w-10 shrink-0 text-center text-xs text-foreground sm:min-w-[50px] sm:text-sm">
							{Math.round(scale * 100)}%
						</span>
						<button
							type="button"
							aria-label="放大"
							disabled={scale >= MAX_SCALE}
							onClick={handleZoomIn}
							className={iconBtn}
						>
							<ZoomIn className="size-4 sm:size-5" />
						</button>

						<div className="mx-0.5 h-5 w-px bg-border sm:mx-1 sm:h-6" />

						<button
							type="button"
							aria-label="左旋转"
							title="左旋转"
							onClick={() => setRotate((prev) => prev - 90)}
							className={iconBtn}
						>
							<RotateCcw className="size-4 sm:size-5" />
						</button>
						<button
							type="button"
							aria-label="右旋转"
							title="右旋转"
							onClick={() => setRotate((prev) => prev + 90)}
							className={iconBtn}
						>
							<RotateCw className="size-4 sm:size-5" />
						</button>

						<button
							type="button"
							aria-label="水平翻转"
							title="水平翻转"
							onClick={() => setFlipX((prev) => !prev)}
							className={iconBtn}
						>
							<FlipHorizontal className="size-4 sm:size-5" />
						</button>
						<button
							type="button"
							aria-label="垂直翻转"
							title="垂直翻转"
							onClick={() => setFlipY((prev) => !prev)}
							className={iconBtn}
						>
							<FlipVertical className="size-4 sm:size-5" />
						</button>

						<div className="mx-0.5 h-5 w-px bg-border sm:mx-1 sm:h-6" />

						<button
							type="button"
							aria-label="重置"
							title="重置（也可双击图片）"
							onClick={handleReset}
							className={iconBtn}
						>
							<RefreshCcw className="size-4 sm:size-5" />
						</button>
					</div>
				) : (
					<div className="order-1" aria-hidden="true" />
				)}

				{canCompare && (
					<div className="pointer-events-none order-3 flex w-full justify-center lg:absolute lg:left-1/2 lg:order-2 lg:w-auto lg:-translate-x-1/2">
						<div
							role="presentation"
							onClick={(e) => e.stopPropagation()}
							className="pointer-events-auto"
						>
							<Segmented
								ariaLabel="查看方式"
								pill
								value={mode}
								onChange={(next) => {
									if (next === "compare") {
										setPair({
											before: cur.group === 0 ? cur.index : 0,
											after: cur.group === 1 ? cur.index : 0,
										});
										setListVisible(true);
									}
									onTargetChange({
										group: cur.group,
										index: cur.index,
										mode: next,
									});
								}}
								options={[
									{ value: "single", label: "单张查看" },
									{ value: "compare", label: "前后对比" },
								]}
								className="bg-mist/90 shadow-[var(--shadow-soft)] backdrop-blur-md"
							/>
						</div>
					</div>
				)}

				<div
					role="presentation"
					onClick={(e) => e.stopPropagation()}
					className="pointer-events-auto order-2 flex shrink-0 items-center gap-1 sm:gap-2 lg:order-3"
				>
					{seq.length > 1 && (
						<>
							<button
								type="button"
								aria-label={listVisible ? "收起图片列表" : "显示图片列表"}
								aria-expanded={listVisible}
								aria-controls="photo-lightbox-list"
								onClick={() => setListVisible((v) => !v)}
								className={cn(
									iconBtn,
									listVisible &&
										"bg-paper-2 font-medium text-foreground shadow-[inset_0_0_0_1px_var(--border)]",
								)}
							>
								<List className="size-4 sm:size-5" />
							</button>
							<span className="num text-xs text-foreground sm:text-sm">
								{counterText}
							</span>
						</>
					)}
					<button
						type="button"
						aria-label="关闭"
						onClick={() => onTargetChange(null)}
						className={iconBtn}
					>
						<X className="size-4 sm:size-5" />
					</button>
				</div>
			</div>

			{/* 左右循环翻页按钮（对齐 violet 白色圆形卡片按钮；移动端隐藏改用轻扫与缩略条） */}
			{mode === "single" && seq.length > 1 && (
				<>
					<button
						type="button"
						aria-label="上一张"
						onClick={(e) => {
							e.stopPropagation();
							go(-1);
						}}
						className="absolute top-1/2 left-2 z-50 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-[var(--shadow-soft)] outline-none transition-colors hover:bg-paper-2 focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] sm:left-4 sm:flex sm:size-12"
					>
						<ChevronLeft className="size-6" />
					</button>
					<button
						type="button"
						aria-label="下一张"
						onClick={(e) => {
							e.stopPropagation();
							go(1);
						}}
						className="absolute top-1/2 right-2 z-50 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-[var(--shadow-soft)] outline-none transition-colors hover:bg-paper-2 focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] sm:right-4 sm:flex sm:size-12"
					>
						<ChevronRight className="size-6" />
					</button>
				</>
			)}

			{/* 底部按组缩略条（对齐 violet 半透明浮条材质，保留整改前/后分组展示） */}
			{seq.length > 1 && listVisible && (
				<div
					id="photo-lightbox-list"
					role="presentation"
					onClick={(e) => e.stopPropagation()}
					className="lg-lightbox-thumb-in absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2.5 overflow-x-auto rounded-xl bg-[var(--sheet-translucent)] px-2.5 py-1.5 shadow-[var(--shadow-soft)] backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:bottom-[max(1rem,env(safe-area-inset-bottom))] sm:px-3 sm:py-2"
				>
					{nonEmptyGroups.map(({ group: g, index: gi }, idx) => (
						<Fragment key={gi}>
							{idx > 0 && (
								<span aria-hidden="true" className="h-6 w-px shrink-0 bg-border" />
							)}
							<ThumbStrip
								label={groups.length > 1 ? g.label : undefined}
								labelWidth="auto"
								photos={g.photos}
								tone="light"
								active={
									mode === "compare"
										? gi === 0
											? beforeIdx
											: gi === 1
												? afterIdx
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
						</Fragment>
					))}
				</div>
			)}
		</div>,
		document.body,
	);
}
