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
	useLayoutEffect,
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
const OPEN_DURATION_MS = 250;
const SLIDE_DURATION_MS = 250;
const CLOSE_DURATION_MS = 300;
const THUMB_DURATION_MS = 180;
const MOTION_EASE = "cubic-bezier(0.22, 0.61, 0.36, 1)";
/** 与 violet 统一的 16–24px 图标线宽（iconProps / .v-button） */
const ICON_STROKE = 1.75;

interface Gesture {
	pointerId: number;
	startX: number;
	startY: number;
	originX: number;
	originY: number;
	mode: "pending" | "swipe" | "pan" | "vertical";
}

interface FlatPhotoItem {
	group: number;
	index: number;
	photo: LightboxPhoto;
}

interface OpeningContext {
	index: number;
	rect: DOMRect | null;
	sources: (HTMLImageElement | undefined)[];
	aspectRatios: (number | undefined)[];
	restore: HTMLElement | null;
}

interface ExitingSlide {
	id: number;
	src: string;
	thumbnail?: string;
	direction: number;
	aspectRatio?: number;
}

interface ClosedSnapshot {
	groups: LightboxGroup[];
	seq: FlatPhotoItem[];
	pos: number;
	mode: "single" | "compare";
	pair: { before: number; after: number };
	title?: string;
}

function clampScale(next: number) {
	return Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
}

function measureViewport() {
	return { width: window.innerWidth, height: window.innerHeight };
}

function prefersReducedMotion() {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function normalizeUrl(src: string): string {
	if (!src || typeof document === "undefined") return src;
	try {
		return new URL(src, document.baseURI).href;
	} catch {
		return src;
	}
}

function imageAspectRatio(image: HTMLImageElement | undefined): number | undefined {
	if (!image) return undefined;
	const width = image.naturalWidth || Number.parseFloat(image.getAttribute("width") ?? "");
	const height = image.naturalHeight || Number.parseFloat(image.getAttribute("height") ?? "");
	return width > 0 && height > 0 ? width / height : undefined;
}

function measureVisibleRect(element: HTMLElement | null | undefined): DOMRect | null {
	if (!element?.isConnected) return null;
	const rect = element.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0 ? rect : null;
}

/**
 * 扫描页面中对应缩略图/原图的 <img> 元素，供开合飞入飞出与焦点归还使用。
 * 忽略灯箱自身内的图片，优先匹配当前触发元素内的 <img>。
 */
function captureOpeningContext(seq: FlatPhotoItem[], initialPos: number): OpeningContext {
	const activeEl =
		typeof document !== "undefined" && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null;
	const initialImage =
		activeEl instanceof HTMLImageElement
			? activeEl
			: (activeEl?.querySelector("img") ?? undefined);
	const candidates =
		typeof document !== "undefined"
			? Array.from(document.querySelectorAll("img"))
					.filter((image) => !image.closest("[data-photo-lightbox]"))
					.map((image) => ({
						image,
						src: normalizeUrl(image.currentSrc || image.src),
					}))
			: [];
	const used = new Set<HTMLImageElement>();
	const sources = seq.map((item, idx) => {
		const urls = new Set([normalizeUrl(item.photo.fullUrl), normalizeUrl(item.photo.thumbUrl)]);
		if (idx === initialPos && initialImage) {
			const initSrc = normalizeUrl(initialImage.currentSrc || initialImage.src);
			if (urls.has(initSrc)) {
				used.add(initialImage);
				return initialImage;
			}
		}
		const match = candidates.find(
			(candidate) => urls.has(candidate.src) && !used.has(candidate.image),
		);
		if (match) used.add(match.image);
		return match?.image;
	});
	const initialSource = sources[initialPos];
	const rect =
		measureVisibleRect(initialSource) ??
		measureVisibleRect(initialImage) ??
		measureVisibleRect(activeEl);
	return {
		index: initialPos,
		rect,
		sources,
		aspectRatios: sources.map(imageAspectRatio),
		restore: activeEl,
	};
}

interface LightboxImageStageProps {
	src: string;
	thumbnail?: string;
	alt: string;
	/** -1 向前、1 向后，0 为初次打开 */
	direction: number;
	triggerRect: DOMRect | null;
	placeholderAspectRatio?: number;
	entered: boolean;
	closing: boolean;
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
 * 预留 90% 视口显示盒；打开时从缩略图位置飞入展开，切换时横向滑入，关闭时回飞归位并复位变换；
 * 支持滚轮缩放、放大拖动、轻扫切图、双击重置与点空白关闭。
 */
function LightboxImageStage({
	src,
	thumbnail,
	alt,
	direction,
	triggerRect,
	placeholderAspectRatio,
	entered,
	closing,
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
	const [openingSettled, setOpeningSettled] = useState(() => direction !== 0);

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
		if (direction !== 0 || !entered || openingSettled) return;
		const timer = window.setTimeout(() => setOpeningSettled(true), OPEN_DURATION_MS);
		return () => window.clearTimeout(timer);
	}, [direction, entered, openingSettled]);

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
		if (!stage || closing) return;
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const unit =
				event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
			onWheelDelta(event.deltaY * unit);
		};
		stage.addEventListener("wheel", onWheel, { passive: false });
		return () => stage.removeEventListener("wheel", onWheel);
	}, [closing, onWheelDelta]);

	const fallbackAspectRatio =
		placeholderAspectRatio ??
		thumbRatio ??
		(triggerRect && triggerRect.width > 0 && triggerRect.height > 0
			? triggerRect.width / triggerRect.height
			: null);
	const sizingBasis =
		naturalSize ??
		(fallbackAspectRatio && Number.isFinite(fallbackAspectRatio)
			? { w: fallbackAspectRatio, h: 1 }
			: null);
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
		if (gestureRef.current || closing) return;
		setOffset((prev) => {
			const clamped = clampOffset(prev);
			return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
		});
	}, [clampOffset, closing]);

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
		if (event.button !== 0 || closing) return;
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

	const hasOriginRect = Boolean(
		box && triggerRect && triggerRect.width > 0 && triggerRect.height > 0,
	);
	const origin =
		hasOriginRect && box && triggerRect
			? {
					x: triggerRect.left + triggerRect.width / 2 - viewport.width / 2,
					y: triggerRect.top + triggerRect.height / 2 - viewport.height / 2,
					scale: Math.min(triggerRect.width / box.width, triggerRect.height / box.height),
				}
			: { x: 0, y: 0, scale: 0.85 };

	const isInitialFrame = !entered && direction === 0 && !closing;
	const frameTransform = closing
		? `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${origin.scale})`
		: isInitialFrame
			? `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${origin.scale})`
			: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(1)`;
	const frameOpacity = closing
		? hasOriginRect
			? 1
			: 0
		: isInitialFrame
			? hasOriginRect
				? 1
				: 0
			: 1;
	const frameTransition =
		isInitialFrame || dragging
			? "none"
			: closing
				? `transform ${CLOSE_DURATION_MS}ms ${MOTION_EASE}, opacity ${CLOSE_DURATION_MS}ms ${MOTION_EASE}`
				: !openingSettled && direction === 0
					? `transform ${OPEN_DURATION_MS}ms ${MOTION_EASE}, opacity ${OPEN_DURATION_MS}ms ${MOTION_EASE}`
					: "transform 200ms ease-out";

	const scaleX = flipX ? -scale : scale;
	const scaleY = flipY ? -scale : scale;
	const imageTransform = closing
		? "scale(1, 1) rotate(0deg)"
		: `scale(${scaleX}, ${scaleY}) rotate(${rotate}deg)`;
	const imageTransition = closing
		? `transform ${CLOSE_DURATION_MS}ms ${MOTION_EASE}, opacity 150ms ease-out`
		: "transform 200ms ease-out, opacity 150ms ease-out";

	const slideClass =
		direction > 0
			? "lg-lightbox-slide-in-right"
			: direction < 0
				? "lg-lightbox-slide-in-left"
				: undefined;

	return (
		<div
			ref={stageRef}
			data-slide-direction={direction}
			className={cn("absolute inset-0 touch-none", slideClass)}
			style={{ pointerEvents: closing ? "none" : "auto" }}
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
					transform: frameTransform,
					opacity: frameOpacity,
					transition: frameTransition,
					willChange: closing || !openingSettled ? "transform, opacity" : undefined,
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
							transition: imageTransition,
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

			{!closing &&
				(failed ? (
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
				) : null)}
		</div>
	);
}

/** 切图时短暂保留的离场图，与入场图同步横向滑出（250ms）。 */
function ExitingSlideStage({ slide }: { slide: ExitingSlide }) {
	const [viewport] = useState(measureViewport);
	const box =
		slide.aspectRatio && Number.isFinite(slide.aspectRatio)
			? (() => {
					const fit = Math.min(
						(viewport.width * 0.9) / slide.aspectRatio,
						viewport.height * 0.9,
					);
					return { width: slide.aspectRatio * fit, height: fit };
				})()
			: null;

	return (
		<div
			aria-hidden="true"
			inert
			data-exiting-slide
			className={cn(
				"pointer-events-none absolute inset-0 flex items-center justify-center",
				slide.direction > 0 ? "lg-lightbox-slide-out-left" : "lg-lightbox-slide-out-right",
			)}
		>
			<div
				className="relative shrink-0"
				style={box ? { width: box.width, height: box.height } : undefined}
			>
				<img
					src={slide.src}
					alt=""
					draggable={false}
					className={cn(
						"rounded-[4px] object-contain shadow-[var(--shadow-soft)] select-none",
						box ? "size-full" : "max-h-[90vh] max-w-[90vw]",
					)}
				/>
			</div>
		</div>
	);
}

/**
 * 全屏照片灯箱（视觉、按钮、图标与开合/切图动效对齐 violet ImagePreview）：
 * 纸色磨砂遮罩、正圆顶栏按钮与 1.75 线宽图标、左右圆形翻页按钮、从缩略图飞入/回飞关闭与横向切图；
 * 保留单张/前后对比胶囊切换与底部按组缩略条。
 */
export function PhotoLightbox({ groups, target, onTargetChange, title }: PhotoLightboxProps) {
	const seq = useMemo<FlatPhotoItem[]>(
		() =>
			groups.flatMap((g, gi) => g.photos.map((p, i) => ({ group: gi, index: i, photo: p }))),
		[groups],
	);
	const canCompareLive =
		groups.length >= 2 && groups[0].photos.length > 0 && groups[1].photos.length > 0;
	const open = target !== null && seq.length > 0;
	const liveMode = canCompareLive && target?.mode === "compare" ? "compare" : "single";
	const livePos = open
		? Math.max(
				0,
				seq.findIndex((s) => s.group === target.group && s.index === target.index),
			)
		: 0;

	const [scale, setScale] = useState(1);
	const [rotate, setRotate] = useState(0);
	const [flipX, setFlipX] = useState(false);
	const [flipY, setFlipY] = useState(false);
	const [resetKey, setResetKey] = useState(0);
	const [listVisible, setListVisible] = useState(true);
	const [listMounted, setListMounted] = useState(true);
	const [loadedSource, setLoadedSource] = useState<string | null>(null);
	const [pair, setPair] = useState({ before: 0, after: 0 });
	const [direction, setDirection] = useState(0);
	const [exitingSlide, setExitingSlide] = useState<ExitingSlide | null>(null);
	const [entered, setEntered] = useState(false);
	const [opening, setOpening] = useState<OpeningContext | null>(null);
	const [returnRect, setReturnRect] = useState<DOMRect | null>(null);

	// 打开与关闭会话状态：关闭时保留上一帧快照 300ms 完成回飞与淡出动画
	const [session, setSession] = useState<{
		open: boolean;
		visible: boolean;
		closing: boolean;
		key: number;
		snapshot: ClosedSnapshot | null;
	}>(() => ({
		open,
		visible: open,
		closing: false,
		key: open ? 1 : 0,
		snapshot: null,
	}));

	const overlayRef = useRef<HTMLDivElement>(null);
	const restoreTo = useRef<HTMLElement | null>(null);
	const scaleRef = useRef(scale);
	scaleRef.current = scale;
	const exitSeqRef = useRef(0);
	const pendingDirRef = useRef<number | null>(null);
	const prevSlideRef = useRef<{
		key: string;
		src: string;
		thumbnail?: string;
		pos: number;
		aspectRatio?: number;
	} | null>(null);
	const lastSnapshotRef = useRef<ClosedSnapshot | null>(null);

	if (open) {
		lastSnapshotRef.current = {
			groups,
			seq,
			pos: livePos,
			mode: liveMode,
			pair,
			title,
		};
	}

	// 在提交前同步会话转换，避免打开首帧复用旧状态或关闭瞬间卸载跳过退场动画
	if (session.open !== open) {
		if (open) {
			const ctx = captureOpeningContext(seq, livePos);
			setOpening(ctx);
			setReturnRect(ctx.rect);
			restoreTo.current = ctx.restore;
			setEntered(false);
			setDirection(0);
			setExitingSlide(null);
			setListVisible(true);
			setListMounted(true);
			setSession({
				open: true,
				visible: true,
				closing: false,
				key: session.key + 1,
				snapshot: null,
			});
		} else {
			const reduced = prefersReducedMotion();
			setSession({
				open: false,
				visible: !reduced && session.visible && lastSnapshotRef.current !== null,
				closing: !reduced && session.visible && lastSnapshotRef.current !== null,
				key: session.key,
				snapshot: lastSnapshotRef.current,
			});
		}
	}

	// 初始挂载即为 open（如单测直接传入 initial target）时补采 opening 上下文
	const initialCapturedRef = useRef(false);
	if (open && !initialCapturedRef.current && opening === null) {
		initialCapturedRef.current = true;
		const ctx = captureOpeningContext(seq, livePos);
		setOpening(ctx);
		setReturnRect(ctx.rect);
		restoreTo.current = ctx.restore;
	}
	if (!open && !session.visible) {
		initialCapturedRef.current = false;
	}

	const activeGroups = open ? groups : (session.snapshot?.groups ?? groups);
	const activeSeq = open ? seq : (session.snapshot?.seq ?? seq);
	const activePos = open ? livePos : (session.snapshot?.pos ?? 0);
	const activeMode = open ? liveMode : (session.snapshot?.mode ?? "single");
	const activePair = open ? pair : (session.snapshot?.pair ?? pair);
	const activeTitle = open ? title : session.snapshot?.title;
	const activeCur = activeSeq[activePos];
	const activeCanCompare =
		activeGroups.length >= 2 &&
		activeGroups[0].photos.length > 0 &&
		activeGroups[1].photos.length > 0;
	const closing = session.closing;
	const visible = session.visible && Boolean(activeCur);

	// 入场双 rAF：让浏览器先提交起始位置（缩略图 rect / opacity 0），下一帧再平滑展开
	useEffect(() => {
		if (!open || !visible) return;
		if (prefersReducedMotion()) {
			setEntered(true);
			return;
		}
		let raf2 = 0;
		const raf1 = window.requestAnimationFrame(() => {
			raf2 = window.requestAnimationFrame(() => setEntered(true));
		});
		return () => {
			window.cancelAnimationFrame(raf1);
			window.cancelAnimationFrame(raf2);
		};
	}, [open, visible]);

	// 关闭退场计时：300ms 后彻底卸载
	useEffect(() => {
		if (!closing) return;
		const timer = window.setTimeout(() => {
			setSession((current) =>
				current.closing
					? { ...current, visible: false, closing: false, snapshot: null }
					: current,
			);
			setExitingSlide(null);
			setOpening(null);
			setReturnRect(null);
		}, CLOSE_DURATION_MS);
		return () => window.clearTimeout(timer);
	}, [closing]);

	// 底部缩略条显隐退场计时
	useEffect(() => {
		if (listVisible) {
			setListMounted(true);
			return;
		}
		if (!listMounted) return;
		const duration = prefersReducedMotion() ? 0 : THUMB_DURATION_MS;
		const timer = window.setTimeout(() => setListMounted(false), duration);
		return () => window.clearTimeout(timer);
	}, [listVisible, listMounted]);

	// 根据当前索引同步页面上的回飞目标 rect（离屏时即时滚入视口），并更新焦点归还目标
	useLayoutEffect(() => {
		if (!open || !opening) return;
		const source = opening.sources[livePos];
		if (!source?.isConnected) {
			setReturnRect(livePos === opening.index ? opening.rect : null);
			return;
		}
		let rect = measureVisibleRect(source);
		if (!rect) {
			setReturnRect(livePos === opening.index ? opening.rect : null);
			return;
		}
		if (
			rect.bottom <= 0 ||
			rect.top >= window.innerHeight ||
			rect.right <= 0 ||
			rect.left >= window.innerWidth
		) {
			source.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
			rect = measureVisibleRect(source);
		}
		setReturnRect(rect);
		restoreTo.current = source.closest("button") ?? source;
	}, [open, livePos, opening]);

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

	// 切图时记录离场图并触发 250ms 横向滑动动画，同时复位缩放、旋转与翻转
	const slideKey =
		open && activeCur ? `${activeCur.group}:${activeCur.index}:${activeCur.photo.fullUrl}` : "";

	useLayoutEffect(() => {
		if (!open || !activeCur) {
			prevSlideRef.current = null;
			return;
		}
		const prev = prevSlideRef.current;
		const currentAspect = opening?.aspectRatios[livePos];
		if (prev && prev.key !== slideKey && liveMode === "single") {
			const nextDir = pendingDirRef.current ?? (Math.sign(livePos - prev.pos) || 1);
			pendingDirRef.current = null;
			setDirection(nextDir);
			updateScale(1);
			setRotate(0);
			setFlipX(false);
			setFlipY(false);
			if (!prefersReducedMotion()) {
				exitSeqRef.current += 1;
				setExitingSlide({
					id: exitSeqRef.current,
					src: prev.src,
					thumbnail: prev.thumbnail,
					direction: nextDir,
					aspectRatio: prev.aspectRatio,
				});
			}
		} else if (!prev) {
			pendingDirRef.current = null;
			updateScale(1);
			setRotate(0);
			setFlipX(false);
			setFlipY(false);
			if (liveMode === "compare") {
				setPair({
					before: activeCur.group === 0 ? activeCur.index : 0,
					after: activeCur.group === 1 ? activeCur.index : 0,
				});
			}
		}
		prevSlideRef.current = {
			key: slideKey,
			src: activeCur.photo.fullUrl,
			thumbnail: activeCur.photo.thumbUrl,
			pos: livePos,
			aspectRatio: currentAspect,
		};
	}, [open, slideKey, liveMode, livePos, activeCur, opening, updateScale]);

	useEffect(() => {
		if (!exitingSlide) return;
		const timer = window.setTimeout(() => setExitingSlide(null), SLIDE_DURATION_MS);
		return () => window.clearTimeout(timer);
	}, [exitingSlide]);

	// 锁住页面滚动（整个可见期间含退场动画），打开时聚焦弹窗，关闭时归还焦点
	useEffect(() => {
		if (!visible) return;
		const body = document.body;
		const prevOverflow = body.style.overflow;
		const prevPaddingRight = body.style.paddingRight;
		const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
		body.style.overflow = "hidden";
		if (scrollbarWidth > 0) {
			body.style.paddingRight = `${Number.parseFloat(getComputedStyle(body).paddingRight) + scrollbarWidth}px`;
		}
		return () => {
			body.style.overflow = prevOverflow;
			body.style.paddingRight = prevPaddingRight;
		};
	}, [visible]);

	useEffect(() => {
		if (!open) return;
		overlayRef.current?.focus();
		return () => {
			restoreTo.current?.focus({ preventScroll: true });
		};
	}, [open]);

	// 当前原图解码完成后低优先级预取前后相邻原图
	useEffect(() => {
		if (!open || !activeCur || loadedSource !== activeCur.photo.fullUrl || seq.length < 2)
			return;
		const neighbors = new Set([
			seq[(livePos + seq.length - 1) % seq.length].photo.fullUrl,
			seq[(livePos + 1) % seq.length].photo.fullUrl,
		]);
		for (const url of neighbors) {
			if (url === loadedSource) continue;
			const image = new Image();
			image.decoding = "async";
			image.fetchPriority = "low";
			image.src = url;
		}
	}, [open, activeCur, loadedSource, seq, livePos]);

	const go = useCallback(
		(delta: number) => {
			if (!open || seq.length < 2) return;
			pendingDirRef.current = delta > 0 ? 1 : -1;
			const next = seq[(livePos + delta + seq.length) % seq.length];
			onTargetChange({ group: next.group, index: next.index, mode: "single" });
		},
		[open, seq, livePos, onTargetChange],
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
			if (liveMode !== "single") return;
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
	}, [open, liveMode, go, handleZoomIn, handleZoomOut, onTargetChange]);

	if (!visible || !activeCur) return null;

	const groupOf = activeGroups[activeCur.group];
	const beforeIdx = activeGroups[0]?.photos.length
		? Math.min(activePair.before, activeGroups[0].photos.length - 1)
		: 0;
	const afterIdx = activeGroups[1]?.photos.length
		? Math.min(activePair.after, activeGroups[1].photos.length - 1)
		: 0;
	const nonEmptyGroups = activeGroups
		.map((g, gi) => ({ group: g, index: gi }))
		.filter(({ group }) => group.photos.length > 0);

	// 与 violet Button iconOnly 一致：正圆按钮、1.75 线宽图标、无外扩聚焦环
	const iconBtn =
		"inline-flex size-8 shrink-0 items-center justify-center rounded-full text-foreground outline-none transition-[background-color,box-shadow,color,opacity] duration-150 ease-out hover:bg-paper-2 active:bg-mist focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] disabled:pointer-events-none disabled:opacity-40 sm:size-9";

	const chromeOpacity = closing ? 0 : entered ? 1 : 0;
	const chromeTransition = closing
		? `opacity ${CLOSE_DURATION_MS}ms ${MOTION_EASE}`
		: `opacity ${OPEN_DURATION_MS}ms ease-out`;

	const counterText =
		activeMode === "compare"
			? `${activeGroups[0].label} ${beforeIdx + 1}/${activeGroups[0].photos.length} · ${activeGroups[1].label} ${afterIdx + 1}/${activeGroups[1].photos.length}`
			: activeGroups.length > 1
				? `${groupOf.label} ${activeCur.index + 1} / ${groupOf.photos.length}`
				: `${activeCur.index + 1} / ${groupOf.photos.length}`;

	return createPortal(
		<div
			key={session.key}
			ref={overlayRef}
			data-photo-lightbox
			data-state={closing ? "closing" : entered ? "open" : "entering"}
			role="dialog"
			aria-modal="true"
			aria-label={activeTitle ? `查看照片：${activeTitle}` : "查看照片"}
			aria-hidden={closing || undefined}
			inert={closing || undefined}
			tabIndex={-1}
			onClick={() => {
				if (!closing) onTargetChange(null);
			}}
			style={{ pointerEvents: closing ? "none" : "auto" }}
			className="fixed inset-0 z-[80] overflow-hidden outline-none"
		>
			{/* 纸色磨砂遮罩（对齐 violet bg-scrim-paper + backdrop-blur-scrim） */}
			<div
				aria-hidden="true"
				className="absolute inset-0 bg-[var(--scrim-paper)] backdrop-blur-[var(--scrim-blur)]"
				style={{ opacity: chromeOpacity, transition: chromeTransition }}
			/>

			{/* 主画布：单张查看（含横向切图与开合飞入飞出）或前后对比 */}
			{activeMode === "single" ? (
				<>
					{exitingSlide && !closing && (
						<ExitingSlideStage key={exitingSlide.id} slide={exitingSlide} />
					)}
					<LightboxImageStage
						key={`${activeCur.group}:${activeCur.index}:${activeCur.photo.fullUrl}`}
						src={activeCur.photo.fullUrl}
						thumbnail={activeCur.photo.thumbUrl}
						alt={`${groupOf.label}第 ${activeCur.index + 1} 张`}
						direction={direction}
						triggerRect={returnRect}
						placeholderAspectRatio={opening?.aspectRatios[activePos]}
						entered={entered}
						closing={closing}
						scale={scale}
						rotate={rotate}
						flipX={flipX}
						flipY={flipY}
						resetKey={resetKey}
						canSwipe={activeSeq.length > 1}
						onLoad={() => setLoadedSource(activeCur.photo.fullUrl)}
						onReset={handleReset}
						onWheelDelta={handleWheel}
						onSwipeLeft={() => go(1)}
						onSwipeRight={() => go(-1)}
					/>
				</>
			) : (
				<div
					className="absolute inset-0 flex items-center justify-center px-4 sm:px-16"
					style={{
						opacity: chromeOpacity,
						transform: closing || !entered ? "scale(0.94)" : "scale(1)",
						transition: closing
							? `opacity ${CLOSE_DURATION_MS}ms ${MOTION_EASE}, transform ${CLOSE_DURATION_MS}ms ${MOTION_EASE}`
							: `opacity ${OPEN_DURATION_MS}ms ${MOTION_EASE}, transform ${OPEN_DURATION_MS}ms ${MOTION_EASE}`,
					}}
				>
					<div
						role="presentation"
						onClick={(e) => e.stopPropagation()}
						className="flex w-full max-w-[1000px] items-center justify-center"
					>
						<CompareSlider
							before={activeGroups[0].photos[beforeIdx]}
							after={activeGroups[1].photos[afterIdx]}
							beforeLabel={activeGroups[0].label}
							afterLabel={activeGroups[1].label}
							className="aspect-[4/3] max-h-[min(78vh,820px)] w-full rounded-xl shadow-[var(--shadow-soft)]"
						/>
					</div>
				</div>
			)}

			{/* 顶部工具栏（左：变换控制；中：单张/对比切换；右：缩略条开关、计数、关闭） */}
			<div
				className="pointer-events-none absolute inset-x-0 top-0 z-50 flex flex-wrap items-center justify-between gap-2 p-2 text-foreground sm:p-4"
				style={{ opacity: chromeOpacity, transition: chromeTransition }}
			>
				{activeMode === "single" ? (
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
							<ZoomOut strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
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
							<ZoomIn strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
						</button>

						<div className="mx-0.5 h-5 w-px bg-[rgba(15,27,45,0.11)] sm:mx-1 sm:h-6" />

						<button
							type="button"
							aria-label="左旋转"
							title="左旋转"
							onClick={() => setRotate((prev) => prev - 90)}
							className={iconBtn}
						>
							<RotateCcw strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
						</button>
						<button
							type="button"
							aria-label="右旋转"
							title="右旋转"
							onClick={() => setRotate((prev) => prev + 90)}
							className={iconBtn}
						>
							<RotateCw strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
						</button>

						<button
							type="button"
							aria-label="水平翻转"
							title="水平翻转"
							onClick={() => setFlipX((prev) => !prev)}
							className={iconBtn}
						>
							<FlipHorizontal
								strokeWidth={ICON_STROKE}
								className="size-4 sm:size-5"
							/>
						</button>
						<button
							type="button"
							aria-label="垂直翻转"
							title="垂直翻转"
							onClick={() => setFlipY((prev) => !prev)}
							className={iconBtn}
						>
							<FlipVertical strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
						</button>

						<div className="mx-0.5 h-5 w-px bg-[rgba(15,27,45,0.11)] sm:mx-1 sm:h-6" />

						<button
							type="button"
							aria-label="重置"
							title="重置（也可双击图片）"
							onClick={handleReset}
							className={iconBtn}
						>
							<RefreshCcw strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
						</button>
					</div>
				) : (
					<div className="order-1" aria-hidden="true" />
				)}

				{activeCanCompare && (
					<div className="pointer-events-none order-3 flex w-full justify-center lg:absolute lg:left-1/2 lg:order-2 lg:w-auto lg:-translate-x-1/2">
						<div
							role="presentation"
							onClick={(e) => e.stopPropagation()}
							className="pointer-events-auto"
						>
							<Segmented
								ariaLabel="查看方式"
								pill
								value={activeMode}
								onChange={(next) => {
									if (next === "compare") {
										setPair({
											before: activeCur.group === 0 ? activeCur.index : 0,
											after: activeCur.group === 1 ? activeCur.index : 0,
										});
										setListVisible(true);
									}
									onTargetChange({
										group: activeCur.group,
										index: activeCur.index,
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
					{activeSeq.length > 1 && (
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
										"bg-paper-2 font-medium text-foreground shadow-[inset_0_0_0_1px_rgba(15,27,45,0.11)]",
								)}
							>
								<List strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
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
						<X strokeWidth={ICON_STROKE} className="size-4 sm:size-5" />
					</button>
				</div>
			</div>

			{/* 左右循环翻页按钮（对齐 violet 白色正圆卡片按钮与 11% 细描边；移动端隐藏） */}
			{activeMode === "single" && activeSeq.length > 1 && (
				<div
					className="pointer-events-none absolute inset-0 z-50"
					style={{ opacity: chromeOpacity, transition: chromeTransition }}
				>
					<button
						type="button"
						aria-label="上一张"
						onClick={(e) => {
							e.stopPropagation();
							go(-1);
						}}
						className="pointer-events-auto absolute top-1/2 left-2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-[rgba(15,27,45,0.11)] bg-surface text-foreground shadow-[var(--shadow-soft)] outline-none transition-[background-color,box-shadow,color] duration-150 ease-out hover:bg-paper-2 active:bg-mist focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] sm:left-4 sm:flex sm:size-12"
					>
						<ChevronLeft strokeWidth={ICON_STROKE} className="size-6" />
					</button>
					<button
						type="button"
						aria-label="下一张"
						onClick={(e) => {
							e.stopPropagation();
							go(1);
						}}
						className="pointer-events-auto absolute top-1/2 right-2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-[rgba(15,27,45,0.11)] bg-surface text-foreground shadow-[var(--shadow-soft)] outline-none transition-[background-color,box-shadow,color] duration-150 ease-out hover:bg-paper-2 active:bg-mist focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)] sm:right-4 sm:flex sm:size-12"
					>
						<ChevronRight strokeWidth={ICON_STROKE} className="size-6" />
					</button>
				</div>
			)}

			{/* 底部按组缩略条（对齐 violet 半透明浮条材质，保留整改前/后分组展示） */}
			{activeSeq.length > 1 && listMounted && (
				<div
					className="pointer-events-none absolute inset-0 z-50"
					style={{ opacity: chromeOpacity, transition: chromeTransition }}
				>
					<div
						id="photo-lightbox-list"
						role="presentation"
						aria-hidden={!listVisible || undefined}
						inert={!listVisible || undefined}
						onClick={(e) => e.stopPropagation()}
						className={cn(
							"pointer-events-auto absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2.5 overflow-x-auto rounded-xl bg-[var(--sheet-translucent)] px-2.5 py-1.5 shadow-[var(--shadow-soft)] backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:bottom-[max(1rem,env(safe-area-inset-bottom))] sm:px-3 sm:py-2",
							listVisible ? "lg-lightbox-thumb-in" : "lg-lightbox-thumb-out",
						)}
					>
						{nonEmptyGroups.map(({ group: g, index: gi }, idx) => (
							<Fragment key={gi}>
								{idx > 0 && (
									<span
										aria-hidden="true"
										className="h-6 w-px shrink-0 bg-[rgba(15,27,45,0.11)]"
									/>
								)}
								<ThumbStrip
									label={activeGroups.length > 1 ? g.label : undefined}
									labelWidth="auto"
									photos={g.photos}
									tone="light"
									active={
										activeMode === "compare"
											? gi === 0
												? beforeIdx
												: gi === 1
													? afterIdx
													: null
											: activeCur.group === gi
												? activeCur.index
												: null
									}
									onSelect={(i) => {
										if (activeMode === "compare" && gi < 2) {
											setPair((p) =>
												gi === 0 ? { ...p, before: i } : { ...p, after: i },
											);
										} else {
											const nextPos = seq.findIndex(
												(s) => s.group === gi && s.index === i,
											);
											if (nextPos !== -1 && nextPos !== livePos) {
												pendingDirRef.current = nextPos > livePos ? 1 : -1;
											}
											onTargetChange({
												group: gi,
												index: i,
												mode: "single",
											});
										}
									}}
									itemLabel={(i) => `${g.label}第 ${i + 1} 张`}
								/>
							</Fragment>
						))}
					</div>
				</div>
			)}
		</div>,
		document.body,
	);
}
