import { cn } from "@shared/lib/cn";
import type { DueInfo } from "../model/due";

const TONE: Record<DueInfo["tone"], string> = {
	over: "bg-st-rej-soft text-st-rej-fg",
	soon: "bg-st-part-soft text-st-part-fg",
	far: "text-muted",
};

/** 期限标记：超期红底、3 天内琥珀底、更远只写文字。传入 null 时不渲染。 */
export function DueBadge({
	info,
	size = "md",
	className,
}: {
	info: DueInfo | null;
	size?: "sm" | "md";
	className?: string;
}) {
	if (!info) return null;
	return (
		<span
			className={cn(
				"num inline-flex shrink-0 items-center font-medium whitespace-nowrap",
				size === "md" ? "h-[22px] rounded-full text-xs" : "h-5 rounded-md text-[11.5px]",
				info.tone === "far" ? "px-0" : size === "md" ? "px-2" : "px-1.5",
				TONE[info.tone],
				className,
			)}
		>
			{info.text}
		</span>
	);
}

/** 迟交标记（待复核里用）：提交晚于期限的天数。 */
export function LateBadge({ days, className }: { days: number; className?: string }) {
	if (days <= 0) return null;
	return (
		<span
			className={cn(
				"num inline-flex h-5 shrink-0 items-center rounded-md bg-st-rej-soft px-1.5 text-[11.5px] font-medium whitespace-nowrap text-st-rej-fg",
				className,
			)}
		>
			迟交 {days} 天
		</span>
	);
}
