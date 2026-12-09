import { LogoMark } from "@shared/ui/Logo";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ChevronDown, ImageOff, Plus } from "lucide-react";

export interface SharePreviewProps {
	title: string;
	description: string;
	selfReport: boolean;
	person?: { name: string; label: string };
	issues: Array<{ key: string; title: string; thumbUrl?: string }>;
}

/**
 * 分享填报页的只读实时预览：与真实页面同一套样式，以名单第一位的身份展示其清单。
 * 以 390×844 手机尺寸绘制后整体缩放，避免为预览另写一套排版。
 */
export function SharePreview({
	title,
	description,
	selfReport,
	person,
	issues,
}: SharePreviewProps) {
	return (
		<div className="flex flex-col items-center">
			<p className="mb-3 text-[12.5px] text-muted">
				{person ? `以「${person.name}」的身份看到的填报页` : "责任人打开链接后看到的样子"}
			</p>
			<div className="h-[709px] w-[328px]">
				<div
					aria-hidden="true"
					className="pointer-events-none relative h-[844px] w-[390px] origin-top-left scale-[0.84] overflow-hidden rounded-[44px] bg-paper shadow-[0_0_0_9px_#fff,var(--shadow-soft)]"
				>
					<div className="px-5 pt-[18px] pb-1.5">
						<div className="flex items-center justify-between">
							<LogoMark size={28} />
							<span className="inline-flex h-[38px] items-center gap-2 rounded-full bg-white pr-3 pl-1 text-[14px] font-medium shadow-[var(--shadow-soft)]">
								<span className="flex size-[30px] items-center justify-center rounded-full bg-brand-soft font-display text-[13px] text-brand-deep">
									{(person?.name ?? "我").slice(0, 1)}
								</span>
								{person?.name ?? "我的名字"}
								{person?.label && (
									<span className="font-normal text-muted">{person.label}</span>
								)}
								<ChevronDown className="size-3.5 text-muted" />
							</span>
						</div>
						<div className="mt-5 flex items-center gap-4">
							<div className="min-w-0 flex-1">
								<div className="text-[13px] text-muted">整改清单</div>
								<div className="mt-1 font-display text-[23px] leading-[1.35] font-semibold">
									{title.trim() || "未命名表单"}
								</div>
								<div className="mt-2 text-[13.5px] font-medium text-muted">
									还剩 {issues.length} 项
								</div>
							</div>
							<ProgressRing value={0} size={78} stroke={7}>
								<span className="num">
									<b className="text-xl font-semibold">0</b>
									<span className="text-[13px] text-muted">/{issues.length}</span>
								</span>
							</ProgressRing>
						</div>
						{description.trim() && (
							<p className="mt-3 rounded-[14px] bg-paper-2 px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
								{description}
							</p>
						)}
					</div>
					{issues.length > 0 ? (
						<>
							<div className="px-[22px] pt-6 pb-2.5 text-[13.5px] text-muted">
								等你整改{" "}
								<b className="num font-semibold text-foreground">{issues.length}</b>
							</div>
							{issues.slice(0, 6).map((iss) => (
								<div
									key={iss.key}
									className="mx-4 mb-2.5 flex items-center gap-3.5 rounded-[18px] bg-white p-2.5 pr-3.5 shadow-[var(--shadow-soft)]"
								>
									<span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[13px] bg-mist text-[#8a93a3]">
										{iss.thumbUrl ? (
											<img
												src={iss.thumbUrl}
												alt=""
												className="size-full object-cover"
											/>
										) : (
											<ImageOff className="size-5" />
										)}
									</span>
									<span className="min-w-0 flex-1">
										<span className="block leading-snug font-medium">
											{iss.title || "（仅上传了现场照片）"}
										</span>
										<span className="mt-2 inline-flex h-6 items-center gap-1.5 rounded-full bg-st-pend-soft px-2.5 text-[12.5px] font-medium text-st-pend-fg">
											<span className="size-1.5 rounded-full bg-current" />
											待整改
										</span>
									</span>
								</div>
							))}
						</>
					) : (
						<div className="mx-4 mt-6 rounded-[22px] bg-white px-6 py-8 text-center text-[14px] leading-relaxed text-muted shadow-[var(--shadow-soft)]">
							{selfReport
								? "还没有上报的问题，发现问题后点下方按钮上报"
								: "添加问题后，这里会出现责任人的整改清单"}
						</div>
					)}
					<span className="absolute bottom-[26px] left-1/2 flex h-[50px] -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-[22px] font-medium whitespace-nowrap text-paper">
						<Plus className="size-[18px]" />
						上报新问题
					</span>
				</div>
			</div>
		</div>
	);
}
