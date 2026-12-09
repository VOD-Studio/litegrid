import { useEffect, useState } from "react";

export interface ProgressRingProps {
	/** 完成比例 0–1 */
	value: number;
	size?: number;
	stroke?: number;
	/** 进度弧颜色；默认品牌钴蓝，满格时自动转为完成绿 */
	color?: string;
	trackColor?: string;
	/** 草稿等未开始状态使用虚线轨道 */
	dashedTrack?: boolean;
	className?: string;
	children?: React.ReactNode;
	label?: string;
}

/**
 * 圆环进度：挂载后从 0 过渡到目标值；中心内容用 HTML 叠放，避免 SVG 文本绑定不可靠。
 */
export function ProgressRing({
	value,
	size = 30,
	stroke = 3.5,
	color,
	trackColor = "var(--color-mist)",
	dashedTrack = false,
	className,
	children,
	label,
}: ProgressRingProps) {
	const [shown, setShown] = useState(0);
	useEffect(() => {
		const id = requestAnimationFrame(() => setShown(Math.max(0, Math.min(1, value))));
		return () => cancelAnimationFrame(id);
	}, [value]);

	const r = (size - stroke) / 2;
	const c = 2 * Math.PI * r;
	const arc = color ?? (value >= 1 ? "var(--st-ok)" : "var(--color-brand)");

	return (
		<span
			className={className}
			style={{ position: "relative", display: "inline-flex", width: size, height: size }}
			{...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
		>
			<svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
				<circle
					cx={size / 2}
					cy={size / 2}
					r={r}
					fill="none"
					stroke={trackColor}
					strokeWidth={stroke}
					strokeDasharray={dashedTrack ? "3 3" : undefined}
				/>
				<circle
					cx={size / 2}
					cy={size / 2}
					r={r}
					fill="none"
					stroke={arc}
					strokeWidth={stroke}
					strokeLinecap="round"
					strokeDasharray={c}
					strokeDashoffset={c * (1 - shown)}
					transform={`rotate(-90 ${size / 2} ${size / 2})`}
					style={{ transition: "stroke-dashoffset 1s cubic-bezier(0.2, 0.8, 0.2, 1)" }}
				/>
			</svg>
			{children && (
				<span className="absolute inset-0 flex items-center justify-center">
					{children}
				</span>
			)}
		</span>
	);
}
