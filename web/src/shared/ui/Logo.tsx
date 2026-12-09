import { cn } from "@shared/lib/cn";

/** 品牌标志：钴蓝圆角方块内的 2×2 方格，右下一格为对勾，寓意「问题已整改」。 */
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 32 32"
			className={cn("shrink-0", className)}
			aria-hidden="true"
		>
			<rect width="32" height="32" rx="9" fill="#1f5bd8" />
			<rect x="7.5" y="7.5" width="7.5" height="7.5" rx="2.2" fill="#f5f7fa" />
			<rect x="17" y="7.5" width="7.5" height="7.5" rx="2.2" fill="#f5f7fa" opacity=".5" />
			<rect x="7.5" y="17" width="7.5" height="7.5" rx="2.2" fill="#f5f7fa" opacity=".5" />
			<path
				d="M17.6 21.2l2.4 2.4 4.6-4.9"
				fill="none"
				stroke="#f5f7fa"
				strokeWidth="2.3"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

/** 标志 + 字标 */
export function Logo({ size = 30, className }: { size?: number; className?: string }) {
	return (
		<span className={cn("inline-flex items-center gap-2.5", className)}>
			<LogoMark size={size} />
			<span className="font-num text-[19px] font-semibold tracking-tight">Litegrid</span>
		</span>
	);
}
