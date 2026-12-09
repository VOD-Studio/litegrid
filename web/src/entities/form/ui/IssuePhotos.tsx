import { cn } from "@shared/lib/cn";
import { CompareSlider } from "@shared/ui/CompareSlider";
import { type LightboxTarget, PhotoLightbox } from "@shared/ui/PhotoLightbox";
import { ProgressiveImage } from "@shared/ui/ProgressiveImage";
import { ThumbStrip } from "@shared/ui/ThumbStrip";
import { ImageOff, Maximize2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getIssueDisplayTitle, type IssueDTO } from "../model/types";

export interface IssuePhotosProps {
	issue: IssueDTO;
	/** 有整改后照片时的对比方式 */
	mode?: "slide" | "side";
	/** 主图区域尺寸，默认 4:3 */
	frameClassName?: string;
	/** 缩略图条排成上下两行（stack）或同一行（inline） */
	stripLayout?: "stack" | "inline";
}

/** 问题首屏封面照片地址（缩略图在前、首张原图在后），避免预取未展示的多图原图打满带宽。 */
export function issuePhotoUrls(issue: IssueDTO): string[] {
	const covers = [issue.original_photos[0], issue.rectification?.photos[0]].filter(
		(p): p is NonNullable<typeof p> => Boolean(p),
	);
	return [...covers.map((p) => p.thumb_url), ...covers.map((p) => p.full_url)].filter(Boolean);
}

/**
 * 问题照片：有整改后照片时显示前后对比，否则显示原图；下方缩略图条单击换对比、双击放大，
 * 「灯箱查看」打开同一组照片。换问题时只重置选中的那一张，不重播动画、不复用上一题的图。
 */
export function IssuePhotos({
	issue,
	mode = "slide",
	frameClassName = "aspect-[4/3]",
	stripLayout = "stack",
}: IssuePhotosProps) {
	const before = issue.original_photos.map((p) => ({
		thumbUrl: p.thumb_url,
		fullUrl: p.full_url,
	}));
	const after = (issue.rectification?.photos ?? []).map((p) => ({
		thumbUrl: p.thumb_url,
		fullUrl: p.full_url,
	}));
	const [bi, setBi] = useState(0);
	const [ai, setAi] = useState(0);
	const [lightbox, setLightbox] = useState<LightboxTarget | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 换问题时回到第一张
	useEffect(() => {
		setBi(0);
		setAi(0);
		setLightbox(null);
	}, [issue.id]);

	const hasAfter = after.length > 0;
	const groups = hasAfter
		? [
				{ label: "整改前", photos: before },
				{ label: "整改后", photos: after },
			]
		: [{ label: "问题原图", photos: before }];
	const afterGroup = before.length ? 1 : 0;
	const submitted = issue.status === "rectified" || issue.status === "partial";

	let frame: React.ReactNode;
	if (before.length && hasAfter) {
		frame = (
			<CompareSlider
				before={before[Math.min(bi, before.length - 1)]}
				after={after[Math.min(ai, after.length - 1)]}
				beforeLabel={`整改前 ${Math.min(bi, before.length - 1) + 1}/${before.length}`}
				afterLabel={`整改后 ${Math.min(ai, after.length - 1) + 1}/${after.length}`}
				mode={mode}
				className={frameClassName}
				onExpand={() =>
					setLightbox({
						group: 1,
						index: ai,
						mode: mode === "slide" ? "compare" : "single",
					})
				}
			/>
		);
	} else if (before.length || hasAfter) {
		const onlyIndex = before.length
			? Math.min(bi, before.length - 1)
			: Math.min(ai, after.length - 1);
		const only = before.length ? before[onlyIndex] : after[onlyIndex];
		frame = (
			<div className={cn("relative overflow-hidden rounded-xl bg-mist", frameClassName)}>
				<ProgressiveImage
					src={only.fullUrl}
					thumbSrc={only.thumbUrl}
					alt={before.length ? "问题原图" : "整改后照片"}
					className="absolute inset-0"
					status
				/>
				<span className="pointer-events-none absolute top-3 left-3 flex h-6 items-center rounded-full bg-[rgba(15,27,45,0.55)] px-2.5 text-xs font-medium text-white backdrop-blur-md">
					{before.length ? "问题原图" : "整改后"}
				</span>
				{!submitted && (
					<span className="pointer-events-none absolute bottom-4 left-1/2 flex h-8 -translate-x-1/2 items-center rounded-full bg-[rgba(245,247,250,0.94)] px-3.5 text-[13px] font-medium whitespace-nowrap shadow-[var(--shadow-soft)]">
						{issue.status === "rejected" ? "等待重新提交" : "等待责任人整改"}
					</span>
				)}
				<button
					type="button"
					onClick={() => setLightbox({ group: 0, index: onlyIndex })}
					className="absolute right-3 bottom-3 z-[3] flex h-8 items-center gap-1.5 rounded-full bg-white/95 px-3 text-[12.5px] font-medium text-ink shadow-[0_4px_24px_rgb(0_0_0/0.08)] outline-none hover:bg-white focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]"
				>
					<Maximize2 className="size-3.5" />
					灯箱查看
				</button>
			</div>
		);
	} else {
		frame = (
			<div
				className={cn(
					"flex flex-col items-center justify-center gap-2 rounded-xl bg-paper text-muted",
					frameClassName,
				)}
			>
				<ImageOff className="size-6" />
				还没有照片
			</div>
		);
	}

	const showStrips = before.length > 1 || hasAfter;
	return (
		<div>
			{frame}
			{showStrips && (
				<div
					className={cn(
						"mt-2.5 flex gap-x-5 gap-y-1",
						stripLayout === "stack" ? "flex-col" : "flex-wrap items-center",
					)}
				>
					{before.length > 0 && (
						<ThumbStrip
							label={
								<>
									{hasAfter ? "整改前" : "原图"}{" "}
									<span className="num">{before.length}</span>
								</>
							}
							photos={before}
							active={bi}
							onSelect={setBi}
							onOpen={(i) => setLightbox({ group: 0, index: i })}
							itemLabel={(i) => `用整改前第 ${i + 1} 张对比`}
						/>
					)}
					{hasAfter && (
						<ThumbStrip
							label={
								<>
									整改后 <span className="num">{after.length}</span>
								</>
							}
							photos={after}
							active={ai}
							onSelect={setAi}
							onOpen={(i) => setLightbox({ group: afterGroup, index: i })}
							itemLabel={(i) => `用整改后第 ${i + 1} 张对比`}
						/>
					)}
					<span
						className={cn(
							"text-xs whitespace-nowrap text-muted",
							stripLayout === "inline" ? "ml-auto" : "pl-[62px]",
						)}
					>
						{hasAfter && before.length
							? "单击换对比 · 双击放大"
							: "单击切换 · 双击放大"}
					</span>
				</div>
			)}
			<PhotoLightbox
				title={getIssueDisplayTitle(issue)}
				groups={groups.filter((g) => g.photos.length > 0)}
				target={lightbox}
				onTargetChange={setLightbox}
			/>
		</div>
	);
}
