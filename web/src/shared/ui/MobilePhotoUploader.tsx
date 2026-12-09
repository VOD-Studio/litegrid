import { Button, Spinner } from "@heroui/react";
import { uploadMultipartWithProgress } from "@shared/api/client";
import { cn } from "@shared/lib/cn";
import { compressImageForUpload } from "@shared/lib/image-compress";
import { Camera, ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PhotoLightbox } from "./PhotoLightbox";

/** 单张已上传或上传中的照片条目 */
export interface UploadedPhotoItem {
	/** 本地稳定 key */
	localId: string;
	/** 上传成功后的服务端 media_id */
	mediaId?: string;
	/** 缩略图地址（上传中为本地 ObjectURL） */
	thumbUrl: string;
	/** 大图地址 */
	fullUrl: string;
	status: "uploading" | "done" | "error";
	progress: number;
	error?: string;
	/** 失败重试时保留的原始文件引用 */
	file?: File;
}

interface UploadResponse {
	id: string;
	thumb_url: string;
	full_url: string;
}

export interface MobilePhotoUploaderProps {
	/** 图片上传目标接口路径（管理员端或公开分享端） */
	uploadUrl: string;
	/** 受控照片列表 */
	value: UploadedPhotoItem[];
	/** 列表变更回调 */
	onChange: (next: UploadedPhotoItem[]) => void;
	/** 最大允许张数，默认 9 */
	maxCount?: number;
	/** 禁用交互（如表单已关闭或提交中） */
	disabled?: boolean;
	/** 紧凑模式（用于抽屉或窄卡片） */
	compact?: boolean;
	/** 方形格子模式（C4 移动端整改单：缩略图与拍照/相册方块同排展示） */
	squareTiles?: boolean;
}

/**
 * 移动端优先照片上传组件（基于 HeroUI Button）：
 * 显式拆分「拍照」（capture="environment"）与「从相册选择」（不带 capture 多选）双入口，
 * 采用等宽双列网格避免窄屏按钮折行，并内置 2048px 自动压缩与单张失败重试。
 */
export function MobilePhotoUploader({
	uploadUrl,
	value,
	onChange,
	maxCount = 9,
	disabled = false,
	compact = false,
	squareTiles = false,
}: MobilePhotoUploaderProps) {
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const albumInputRef = useRef<HTMLInputElement>(null);
	const latestRef = useRef(value);
	latestRef.current = value;
	const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

	useEffect(() => {
		return () => {
			for (const item of latestRef.current) {
				if (item.thumbUrl.startsWith("blob:")) {
					URL.revokeObjectURL(item.thumbUrl);
				}
			}
		};
	}, []);

	const updateItem = (
		localId: string,
		updater: (prev: UploadedPhotoItem) => UploadedPhotoItem,
	) => {
		const next = latestRef.current.map((item) =>
			item.localId === localId ? updater(item) : item,
		);
		latestRef.current = next;
		onChange(next);
	};

	const uploadOne = async (localId: string, file: File) => {
		updateItem(localId, (prev) => ({
			...prev,
			status: "uploading",
			progress: 5,
			error: undefined,
		}));
		try {
			const { blob, filename } = await compressImageForUpload(file);
			const res = await uploadMultipartWithProgress<UploadResponse>(
				uploadUrl,
				blob,
				filename,
				(pct) => {
					updateItem(localId, (prev) => ({
						...prev,
						progress: Math.max(prev.progress, pct),
					}));
				},
			);
			updateItem(localId, (prev) => ({
				...prev,
				mediaId: res.id,
				thumbUrl: res.thumb_url,
				fullUrl: res.full_url,
				status: "done",
				progress: 100,
				error: undefined,
				file: undefined,
			}));
		} catch (err) {
			const message = err instanceof Error ? err.message : "上传失败，请重试";
			updateItem(localId, (prev) => ({
				...prev,
				status: "error",
				error: message,
			}));
		}
	};

	const handleFilesSelected = (fileList: FileList | null) => {
		if (!fileList || fileList.length === 0) return;
		const remaining = Math.max(0, maxCount - latestRef.current.length);
		const picked = Array.from(fileList).slice(0, remaining);
		if (picked.length === 0) return;

		const added: UploadedPhotoItem[] = picked.map((file) => {
			const preview =
				typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
			return {
				localId: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
				thumbUrl: preview,
				fullUrl: preview,
				status: "uploading",
				progress: 1,
				file,
			};
		});

		const next = [...latestRef.current, ...added];
		latestRef.current = next;
		onChange(next);

		void (async () => {
			for (const item of added) {
				if (item.file) {
					await uploadOne(item.localId, item.file);
				}
			}
		})();
	};

	const removeItem = (localId: string) => {
		const target = latestRef.current.find((i) => i.localId === localId);
		if (target?.thumbUrl.startsWith("blob:")) {
			URL.revokeObjectURL(target.thumbUrl);
		}
		const next = latestRef.current.filter((i) => i.localId !== localId);
		latestRef.current = next;
		onChange(next);
	};

	const canAddMore = !disabled && value.length < maxCount;
	const lightboxPhotos = value.map((v) => ({
		thumbUrl: v.thumbUrl,
		fullUrl: v.fullUrl || v.thumbUrl,
	}));

	const hiddenInputs = canAddMore ? (
		<>
			{/* 显式拍照入口：capture="environment" 直拉后置相机 */}
			<input
				ref={cameraInputRef}
				type="file"
				accept="image/*"
				capture="environment"
				className="hidden"
				aria-label="拍照上传输入"
				onChange={(e) => {
					handleFilesSelected(e.target.files);
					e.target.value = "";
				}}
			/>
			{/* 显式相册入口：不加 capture，兼容 Android 微信多选相册 */}
			<input
				ref={albumInputRef}
				type="file"
				accept="image/*"
				multiple
				className="hidden"
				aria-label="相册选择输入"
				onChange={(e) => {
					handleFilesSelected(e.target.files);
					e.target.value = "";
				}}
			/>
		</>
	) : null;

	return (
		<div className="space-y-2.5">
			{hiddenInputs}

			{(value.length > 0 || (squareTiles && canAddMore)) && (
				<div
					className={cn(
						"grid gap-2",
						squareTiles
							? "grid-cols-3"
							: compact
								? "grid-cols-3 sm:grid-cols-4"
								: "grid-cols-3 sm:grid-cols-4 md:grid-cols-5",
					)}
				>
					{value.map((item, idx) => (
						<div
							key={item.localId}
							className="group relative aspect-square overflow-hidden rounded-xl border border-transparent bg-mist"
						>
							<button
								type="button"
								onClick={() => setLightboxIndex(idx)}
								className="block size-full cursor-zoom-in"
								aria-label={`预览第 ${idx + 1} 张照片`}
							>
								{item.thumbUrl ? (
									<img
										src={item.thumbUrl}
										alt={`已上传照片 ${idx + 1}`}
										className="size-full object-cover"
										loading="lazy"
									/>
								) : (
									<div className="flex size-full items-center justify-center text-xs text-muted">
										照片 {idx + 1}
									</div>
								)}
							</button>

							{item.status === "uploading" && (
								<div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 text-white">
									<Spinner size="sm" color="current" />
									<span className="mt-1 text-xs font-medium">
										{item.progress}%
									</span>
								</div>
							)}

							{item.status === "error" && (
								<div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-ink/85 p-2 text-center text-white">
									<span className="line-clamp-2 text-[11px] leading-tight">
										{item.error ?? "上传失败"}
									</span>
									{item.file && (
										<Button
											size="sm"
											variant="secondary"
											onPress={() =>
												item.file && void uploadOne(item.localId, item.file)
											}
											className="h-6 min-w-0 px-2 text-[11px]"
										>
											<RotateCcw className="size-3" />
											重试
										</Button>
									)}
								</div>
							)}

							{!disabled && (
								<button
									type="button"
									onClick={() => removeItem(item.localId)}
									className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-black/65 text-white shadow-xs transition hover:bg-st-rej"
									aria-label={`删除第 ${idx + 1} 张照片`}
								>
									<Trash2 className="size-3.5" />
								</button>
							)}
						</div>
					))}

					{squareTiles && canAddMore && (
						<>
							<button
								type="button"
								onClick={() => cameraInputRef.current?.click()}
								className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl bg-white text-brand shadow-[inset_0_0_0_1.5px_#c9d8f5] transition active:scale-95 active:bg-brand-soft disabled:opacity-50"
							>
								<Camera className="size-5 text-muted" />
								<span className="text-xs font-medium whitespace-nowrap">拍照</span>
							</button>
							<button
								type="button"
								onClick={() => albumInputRef.current?.click()}
								className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl bg-white text-brand shadow-[inset_0_0_0_1.5px_#c9d8f5] transition active:scale-95 active:bg-brand-soft disabled:opacity-50"
							>
								<ImagePlus className="size-5 text-muted" />
								<span className="text-xs font-medium whitespace-nowrap">相册</span>
							</button>
						</>
					)}
				</div>
			)}

			{!squareTiles && canAddMore && (
				<div className="space-y-1.5">
					<div className="grid grid-cols-2 gap-2.5">
						<Button
							variant="secondary"
							fullWidth
							onPress={() => cameraInputRef.current?.click()}
							className="h-10 whitespace-nowrap"
						>
							<Camera className="size-4 shrink-0" />
							<span>拍照上传</span>
						</Button>
						<Button
							variant="outline"
							fullWidth
							onPress={() => albumInputRef.current?.click()}
							className="h-10 whitespace-nowrap"
						>
							<ImagePlus className="size-4 shrink-0" />
							<span>相册选图</span>
						</Button>
					</div>

					<p className="text-[11px] text-muted">
						已上传 {value.length} / {maxCount} 张 · 自动高清压缩，支持多选
					</p>
				</div>
			)}

			<PhotoLightbox
				groups={[{ label: "我拍的照片", photos: lightboxPhotos }]}
				target={lightboxIndex === null ? null : { group: 0, index: lightboxIndex }}
				onTargetChange={(t) => setLightboxIndex(t ? t.index : null)}
			/>
		</div>
	);
}
