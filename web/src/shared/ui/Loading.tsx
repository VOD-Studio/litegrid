import { cn } from "@shared/lib/cn";
import type { ReactNode } from "react";

/**
 * 统一加载规范：
 * - 页面级：工作区顶部 2px 不确定进度条（TopProgress）+ 与真实布局一致的骨架（PageSkeleton）。
 * - 局部：区块内用 Skeleton 拼出占位；按钮里用小转圈。
 * 骨架延迟 120ms 才淡入，快速返回的请求不会闪一下；减弱动态时不做闪光。
 */

/** 闪光占位块；尺寸与圆角由 className 决定。 */
export function Skeleton({ className }: { className?: string }) {
	return <span aria-hidden="true" className={cn("lg-skeleton block", className)} />;
}

/** 加载区域：对读屏宣告「正在加载」，视觉上只显示子元素（骨架）。 */
export function LoadingRegion({
	label,
	className,
	children,
}: {
	label: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			role="status"
			aria-busy="true"
			aria-live="polite"
			className={cn("lg-loading-in", className)}
		>
			<span className="sr-only">{label}</span>
			{children}
		</div>
	);
}

/** 顶部不确定进度条：首屏数据或路由切换未就绪时显示，延迟出现避免闪烁。 */
export function TopProgress({ active, className }: { active: boolean; className?: string }) {
	return (
		<div
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-x-0 top-0 z-[60] h-[2px] overflow-hidden transition-opacity duration-300",
				active ? "opacity-100 delay-150" : "opacity-0",
				className,
			)}
		>
			{active && (
				<span className="lg-indeterminate absolute inset-y-0 w-[30%] rounded-full bg-brand" />
			)}
		</div>
	);
}

/** 小转圈：按钮与行内状态用，颜色跟随文字。 */
export function InlineSpinner({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-70",
				className,
			)}
		/>
	);
}

/** 列表行骨架：可选缩略图 / 头像，宽度按下标错开，看起来像真实内容。 */
export function SkeletonRows({
	count = 6,
	thumb = false,
	avatar = false,
	rowClassName = "h-[46px]",
}: {
	count?: number;
	thumb?: boolean;
	avatar?: boolean;
	rowClassName?: string;
}) {
	const widths = ["w-[46%]", "w-[62%]", "w-[38%]", "w-[54%]", "w-[44%]", "w-[58%]"];
	return (
		<div className="flex flex-col gap-0.5">
			{Array.from({ length: count }, (_, i) => (
				<div key={i} className={cn("flex items-center gap-3 px-3", rowClassName)}>
					{avatar && <Skeleton className="size-[30px] rounded-full" />}
					{thumb && <Skeleton className="h-10 w-[52px] rounded-lg" />}
					<div className="flex min-w-0 flex-1 flex-col gap-2">
						<Skeleton className={cn("h-3.5 rounded", widths[i % widths.length])} />
						{thumb && <Skeleton className="h-3 w-[28%] rounded" />}
					</div>
					<Skeleton className="h-3 w-16 rounded" />
				</div>
			))}
		</div>
	);
}

/** 页面骨架：与各页真实结构一致的占位。 */
export function PageSkeleton({
	variant,
	label = "正在加载",
}: {
	variant: "list" | "workspace" | "split" | "report" | "mobile";
	label?: string;
}) {
	if (variant === "mobile") {
		return (
			<LoadingRegion label={label} className="flex flex-col gap-3 px-5 pt-5">
				<Skeleton className="h-7 w-7 rounded-lg" />
				<div className="mt-3 flex items-center gap-4">
					<div className="flex flex-1 flex-col gap-2.5">
						<Skeleton className="h-3 w-20 rounded" />
						<Skeleton className="h-6 w-3/4 rounded-md" />
						<Skeleton className="h-3 w-24 rounded" />
					</div>
					<Skeleton className="size-[78px] rounded-full" />
				</div>
				<div className="mt-4 flex flex-col gap-2.5">
					{[0, 1, 2].map((i) => (
						<div
							key={i}
							className="flex items-center gap-3 rounded-[18px] bg-white p-3"
						>
							<Skeleton className="size-16 rounded-[14px]" />
							<div className="flex flex-1 flex-col gap-2">
								<Skeleton className="h-4 w-4/5 rounded" />
								<Skeleton className="h-3 w-1/2 rounded" />
								<Skeleton className="h-5 w-16 rounded-full" />
							</div>
						</div>
					))}
				</div>
			</LoadingRegion>
		);
	}

	const header = (
		<div className="flex items-end justify-between gap-4 px-5 pt-7 pb-5 md:px-10">
			<div className="flex flex-col gap-2.5">
				<Skeleton className="h-7 w-40 rounded-md" />
				<Skeleton className="h-3.5 w-72 rounded" />
			</div>
			<div className="hidden gap-2 sm:flex">
				<Skeleton className="h-9 w-24 rounded-[10px]" />
				<Skeleton className="h-9 w-28 rounded-[10px]" />
			</div>
		</div>
	);

	if (variant === "split") {
		return (
			<LoadingRegion label={label} className="flex min-h-0 flex-1 flex-col">
				{header}
				<div className="grid min-h-0 flex-1 gap-4 px-4 md:grid-cols-[392px_minmax(0,1fr)] md:px-3">
					<SkeletonRows count={7} thumb rowClassName="h-[62px]" />
					<div className="hidden flex-col gap-4 rounded-2xl bg-paper p-6 md:flex">
						<Skeleton className="h-6 w-1/2 rounded-md" />
						<Skeleton className="h-[clamp(240px,42vh,400px)] w-full rounded-xl" />
						<div className="flex gap-1.5">
							{[0, 1, 2, 3].map((i) => (
								<Skeleton key={i} className="h-[46px] w-[60px] rounded-[9px]" />
							))}
						</div>
					</div>
				</div>
			</LoadingRegion>
		);
	}

	if (variant === "report") {
		return (
			<LoadingRegion label={label} className="flex flex-col gap-6">
				<div className="flex flex-wrap gap-8">
					{[0, 1, 2, 3, 4].map((i) => (
						<div key={i} className="flex flex-col gap-2.5">
							<Skeleton className="h-3 w-20 rounded" />
							<Skeleton className="h-9 w-24 rounded-md" />
						</div>
					))}
				</div>
				<Skeleton className="h-[280px] w-full rounded-2xl" />
				<SkeletonRows count={6} avatar rowClassName="h-[52px]" />
			</LoadingRegion>
		);
	}

	return (
		<LoadingRegion label={label} className="flex min-h-0 flex-1 flex-col">
			{header}
			{variant === "workspace" && (
				<div className="flex gap-2 px-5 pb-3 md:px-10">
					{[0, 1, 2, 3].map((i) => (
						<Skeleton key={i} className="h-8 w-20 rounded-lg" />
					))}
				</div>
			)}
			<div className="px-3 md:px-7">
				<SkeletonRows
					count={8}
					avatar={variant === "list"}
					thumb={variant === "workspace"}
				/>
			</div>
		</LoadingRegion>
	);
}
