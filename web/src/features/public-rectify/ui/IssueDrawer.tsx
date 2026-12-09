import { getIssueDisplayTitle, type IssueDTO } from "@entities/form/model/types";
import { IssueStatusBadge } from "@entities/form/ui/StatusBadge";
import { MobilePhotoUploader, type UploadedPhotoItem } from "@shared/ui/MobilePhotoUploader";
import { PhotoCarousel } from "@shared/ui/PhotoCarousel";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { Segmented } from "@shared/ui/Segmented";
import { Sheet } from "@shared/ui/Sheet";
import { Check, X } from "lucide-react";

/** 单条问题在本机的整改草稿；关闭抽屉不会丢失 */
export interface IssueDraft {
	status: "partial" | "rectified";
	photos: UploadedPhotoItem[];
	note: string;
	dirty: boolean;
}

export function buildInitialDraft(iss: IssueDTO): IssueDraft {
	return {
		status: iss.status === "partial" ? "partial" : "rectified",
		photos: (iss.rectification?.photos ?? []).map((p) => ({
			localId: p.media_id,
			mediaId: p.media_id,
			thumbUrl: p.thumb_url,
			fullUrl: p.full_url,
			status: "done" as const,
			progress: 100,
		})),
		note: iss.rectification?.note ?? "",
		dirty: false,
	};
}

/**
 * 草稿是否可以提交：完全整改至少 1 张照片（开启必填说明时还需说明）；
 * 部分整改照片与说明至少一项。上传中或上传失败的照片会阻止提交。
 */
export function draftReady(d: IssueDraft, requireNote: boolean) {
	if (d.photos.some((p) => p.status !== "done")) return false;
	const photos = d.photos.filter((p) => p.mediaId).length;
	const note = d.note.trim();
	if (d.status === "partial") return photos > 0 || note.length > 0;
	return photos > 0 && (!requireNote || note.length > 0);
}

export interface IssueDrawerProps {
	issue: IssueDTO | null;
	draft: IssueDraft | null;
	open: boolean;
	onClose: () => void;
	onChange: (next: IssueDraft) => void;
	onSubmit: () => void;
	submitting: boolean;
	readOnly: boolean;
	uploadUrl: string;
	maxPhotos: number;
	requireNote: boolean;
	/** 打开灯箱查看问题原图 */
	onOpenPhotos: (photos: Array<{ thumbUrl: string; fullUrl: string }>, index: number) => void;
}

/** 整改抽屉：看问题原图与要求 → 拍整改照片 → 选整改程度 → 只提交这一项 */
export function IssueDrawer({
	issue,
	draft,
	open,
	onClose,
	onChange,
	onSubmit,
	submitting,
	readOnly,
	uploadUrl,
	maxPhotos,
	requireNote,
	onOpenPhotos,
}: IssueDrawerProps) {
	if (!issue || !draft)
		return (
			<Sheet open={false} onClose={onClose} ariaLabel="整改" side="bottom">
				{null}
			</Sheet>
		);
	const ready = draftReady(draft, requireNote);
	const partial = draft.status === "partial";
	const originals = issue.original_photos.map((p) => ({
		thumbUrl: p.thumb_url,
		fullUrl: p.full_url,
	}));
	const uploading = draft.photos.some((p) => p.status === "uploading");
	const set = (patch: Partial<IssueDraft>) => onChange({ ...draft, ...patch, dirty: true });

	let label = partial ? "提交进度" : "提交整改";
	if (submitting) label = "正在提交…";
	else if (uploading) label = "照片上传中…";
	else if (!ready) label = partial ? "拍照或写进度后提交" : "先拍一张整改后的照片";

	return (
		<Sheet
			open={open}
			onClose={onClose}
			ariaLabel={`整改：${getIssueDisplayTitle(issue)}`}
			side="bottom"
		>
			<div className="shrink-0 px-5 pt-2 pb-2.5">
				<div
					className="mx-auto h-[5px] w-10 rounded-full bg-[#c9d0da]"
					aria-hidden="true"
				/>
				<div className="mt-2.5 flex items-center gap-3">
					<IssueStatusBadge
						status={issue.status}
						label={issue.status === "rejected" ? "被驳回，需重拍" : undefined}
					/>
					<span className="flex-1" />
					<button
						type="button"
						onClick={onClose}
						aria-label="关闭"
						className="flex size-9 items-center justify-center rounded-full bg-mist text-ink-2 active:scale-95"
					>
						<X className="size-4" />
					</button>
				</div>
			</div>

			<ScrollArea
				className="flex-1"
				fadeColor="var(--background)"
				viewportClassName="px-5 pt-0 pb-6"
				aria-label="问题详情"
			>
				{originals.length > 0 && (
					<PhotoCarousel
						photos={originals}
						label="问题原图"
						onOpen={(i) => onOpenPhotos(originals, i)}
						className="mt-1"
					/>
				)}
				<h2 className="mt-4 font-display text-[21px] leading-[1.45] font-semibold">
					{getIssueDisplayTitle(issue)}
				</h2>
				{issue.title.trim() && issue.description.trim() && (
					<p className="mt-1.5 text-[14px] leading-relaxed whitespace-pre-wrap text-muted">
						{issue.description}
					</p>
				)}
				{issue.status === "rejected" && (
					<div className="mt-3.5 rounded-[14px] bg-st-rej-soft px-4 py-3 text-[14.5px] leading-relaxed text-[#8a2219]">
						<div className="text-[12.5px] opacity-75">管理员驳回了上次提交</div>
						{issue.rectification?.rejected_reason || "请重新拍照后提交"}
					</div>
				)}

				{readOnly ? (
					<div className="mt-5 rounded-[14px] bg-white px-4 py-3.5 text-[14px] text-muted">
						表单已停止收集，只能查看。
					</div>
				) : (
					<>
						<div className="mt-6 flex items-baseline justify-between">
							<span className="font-semibold">
								{partial ? "阶段性照片（选填）" : "整改后的照片"}
							</span>
							<span className="num text-[14px] text-muted">
								{draft.photos.length} / {maxPhotos}
							</span>
						</div>
						<div className="mt-2.5">
							<MobilePhotoUploader
								uploadUrl={uploadUrl}
								value={draft.photos}
								onChange={(photos) => set({ photos })}
								maxCount={maxPhotos}
								squareTiles
								disabled={submitting}
							/>
						</div>

						<div className="mt-6 font-semibold">整改到哪一步了？</div>
						<Segmented
							className="mt-2.5"
							fill
							ariaLabel="整改程度"
							value={draft.status}
							onChange={(status) => set({ status })}
							options={[
								{ value: "rectified", label: "已全部整改" },
								{ value: "partial", label: "还在进行中" },
							]}
						/>
						<p className="mt-2 text-[13px] leading-relaxed text-muted">
							{partial
								? "提交后这一项仍留在清单里，做完再来提交一次。照片和说明至少填一项。"
								: requireNote
									? "至少拍 1 张整改后的照片，并写一句整改说明。"
									: "至少拍 1 张整改后的照片，提交后管理员会收到。"}
						</p>
						<textarea
							value={draft.note}
							onChange={(e) => set({ note: e.target.value })}
							rows={2}
							placeholder={
								partial
									? "说说现在进展到哪了，预计什么时候完成"
									: requireNote
										? "整改说明（必填）：做了哪些整改"
										: "补充说明（选填）"
							}
							aria-label="整改说明"
							className="mt-3.5 block w-full resize-none rounded-[14px] bg-white px-3.5 py-3 text-[15px] leading-relaxed shadow-[var(--shadow-soft)] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--focus)]"
						/>
					</>
				)}
			</ScrollArea>

			{!readOnly && (
				<div className="safe-bottom shrink-0 bg-gradient-to-t from-paper from-75% to-transparent px-5 pt-3">
					<button
						type="button"
						onClick={onSubmit}
						disabled={!ready || submitting}
						className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-base font-semibold text-white transition active:scale-[0.98] disabled:bg-mist-2 disabled:text-[#8792a2]"
					>
						{ready && !submitting && <Check className="size-5" />}
						{label}
					</button>
				</div>
			)}
		</Sheet>
	);
}
