import { cn } from "@shared/lib/cn";

/** 品牌标志：靛蓝圆角矩形内的 2×2 工程栅格，右下一格为对勾，寓意「工作交付与整改闭环」。 */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 32 32"
			className={cn("shrink-0", className)}
			aria-hidden="true"
		>
			<rect width="32" height="32" rx="7" fill="#4f46e5" />
			<rect x="7" y="7" width="8" height="8" rx="1.8" fill="#ffffff" />
			<rect x="17" y="7" width="8" height="8" rx="1.8" fill="#ffffff" opacity=".45" />
			<rect x="7" y="17" width="8" height="8" rx="1.8" fill="#ffffff" opacity=".45" />
			<path
				d="M17.5 21.3l2.4 2.4 4.7-5"
				fill="none"
				stroke="#ffffff"
				strokeWidth="2.4"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

/** 标志 + 字标（支持暗色侧栏与浅色画布） */
export function Logo({
	size = 28,
	dark = false,
	className,
}: {
	size?: number;
	dark?: boolean;
	className?: string;
}) {
	return (
		<span className={cn("inline-flex items-center gap-2.5", className)}>
			<LogoMark size={size} />
			<span
				className={cn(
					"font-num text-[17px] font-semibold tracking-tight",
					dark ? "text-white" : "text-foreground",
				)}
			>
				LiteGrid
			</span>
		</span>
	);
}
