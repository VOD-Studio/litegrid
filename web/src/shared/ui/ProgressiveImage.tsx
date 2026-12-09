import { cn } from "@shared/lib/cn";
import { type CSSProperties, useEffect, useRef, useState } from "react";

const preloaded = new Set<string>();
const PRELOAD_IDLE_DELAY_MS = 120;

let activeForegroundLoads = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let preloadInFlight = false;
let preloadQueue: string[] = [];
let preloadGeneration = 0;

function clearIdleTimer() {
	if (idleTimer !== null) {
		clearTimeout(idleTimer);
		idleTimer = null;
	}
}

function pumpPreloadQueue() {
	if (preloadInFlight || activeForegroundLoads > 0 || preloadQueue.length === 0) return;

	while (preloadQueue.length > 0) {
		const url = preloadQueue.shift();
		if (!url || preloaded.has(url)) continue;

		preloadInFlight = true;
		const img = new Image();
		img.decoding = "async";
		img.fetchPriority = "low";
		const settle = (ok: boolean) => {
			if (ok) preloaded.add(url);
			preloadInFlight = false;
			if (activeForegroundLoads === 0 && preloadQueue.length > 0) {
				pumpPreloadQueue();
			}
		};
		img.onload = () => settle(true);
		img.onerror = () => settle(false);
		img.src = url;
		return;
	}
}

function schedulePreloadPump() {
	clearIdleTimer();
	if (preloadInFlight || activeForegroundLoads > 0 || preloadQueue.length === 0) return;
	idleTimer = setTimeout(() => {
		idleTimer = null;
		pumpPreloadQueue();
	}, PRELOAD_IDLE_DELAY_MS);
}

function beginForegroundLoad() {
	activeForegroundLoads += 1;
	clearIdleTimer();
}

function endForegroundLoad() {
	activeForegroundLoads = Math.max(0, activeForegroundLoads - 1);
	if (activeForegroundLoads === 0) {
		schedulePreloadPump();
	}
}

/**
 * 低优先级串行预取图片，返回取消函数。
 * 前景图正在加载时自动暂停，避免在低带宽链路上通过 HTTP/2 抢占当前缩略图与原图通道；
 * 重复调用会替换旧的待预取队列，且仅在真正加载成功后才记入缓存集合。
 */
export function preloadImages(urls: string[]): () => void {
	const gen = ++preloadGeneration;
	const seen = new Set<string>();
	preloadQueue = [];
	for (const url of urls) {
		if (!url || preloaded.has(url) || seen.has(url)) continue;
		seen.add(url);
		preloadQueue.push(url);
	}
	schedulePreloadPump();

	return () => {
		if (preloadGeneration === gen) {
			preloadQueue = [];
			clearIdleTimer();
		}
	};
}

/** 仅用于测试重置模块级预取状态。 */
export function __resetPreloadStateForTest() {
	clearIdleTimer();
	preloaded.clear();
	activeForegroundLoads = 0;
	preloadInFlight = false;
	preloadQueue = [];
	preloadGeneration = 0;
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
 * 渐进加载：缩略图高优先级先行显示模糊预览，原图解码后淡入；前景原图加载期间暂停后台预取。
 * 原图元素按地址重建（key），换图时绝不残留上一张；尺寸由容器决定，加载前后不跳动。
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
	const imgRef = useRef<HTMLImageElement>(null);
	const finishRef = useRef<(() => void) | null>(null);
	const [loaded, setLoaded] = useState<string | null>(null);
	const ready = loaded === src;
	const fitCls = fit === "cover" ? "object-cover" : "object-contain";

	useEffect(() => {
		if (!src) return;
		const el = imgRef.current;
		if (el?.complete && el.naturalWidth > 0) {
			preloaded.add(src);
			setLoaded(src);
			return;
		}
		let active = true;
		beginForegroundLoad();
		const finish = () => {
			if (!active) return;
			active = false;
			endForegroundLoad();
		};
		finishRef.current = finish;
		return () => {
			finish();
			if (finishRef.current === finish) finishRef.current = null;
		};
	}, [src]);

	return (
		<div className={cn("overflow-hidden", className ?? "relative")}>
			{thumbSrc && thumbSrc !== src && (
				<img
					src={thumbSrc}
					alt=""
					aria-hidden="true"
					fetchPriority="high"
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
				ref={imgRef}
				src={src}
				alt={alt}
				decoding="async"
				fetchPriority="auto"
				draggable={false}
				onLoad={() => {
					preloaded.add(src);
					setLoaded(src);
					finishRef.current?.();
				}}
				onError={() => {
					finishRef.current?.();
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
