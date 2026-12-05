const MAX_SIDE = 2048;
const JPEG_QUALITY = 0.82;

export interface CompressedImageResult {
	blob: Blob;
	filename: string;
}

/**
 * 客户端自动纠正方向并压缩图片至最长边 ≤ 2048px（JPEG 0.82），
 * 降低移动端弱网上传耗时与导出包体积；不支持 Canvas/ImageBitmap 时安全回退原文件。
 */
export async function compressImageForUpload(file: File): Promise<CompressedImageResult> {
	const safeBase = file.name.replace(/\.[^.]+$/, "") || "photo";
	const targetFilename = `${safeBase}.jpg`;

	if (typeof window === "undefined" || typeof document === "undefined") {
		return { blob: file, filename: file.name };
	}

	try {
		// createImageBitmap 在现代 iOS/Android 浏览器会自动遵循 EXIF 方向
		if (typeof createImageBitmap === "function") {
			const bitmap = await createImageBitmap(file);
			try {
				const { width, height } = fitDimensions(bitmap.width, bitmap.height, MAX_SIDE);
				const canvas = document.createElement("canvas");
				canvas.width = width;
				canvas.height = height;
				const ctx = canvas.getContext("2d");
				if (!ctx) return { blob: file, filename: file.name };
				ctx.drawImage(bitmap, 0, 0, width, height);
				const blob = await canvasToJpegBlob(canvas, JPEG_QUALITY);
				if (blob) {
					return { blob, filename: targetFilename };
				}
			} finally {
				bitmap.close();
			}
		}
	} catch {
		// 某些环境或非标准编码回退原文件，由服务端 imaging.Decode 兜底
	}

	return { blob: file, filename: file.name };
}

function fitDimensions(w: number, h: number, maxSide: number): { width: number; height: number } {
	if (w <= maxSide && h <= maxSide) {
		return { width: w, height: h };
	}
	const ratio = Math.min(maxSide / w, maxSide / h);
	return {
		width: Math.max(1, Math.round(w * ratio)),
		height: Math.max(1, Math.round(h * ratio)),
	};
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
	});
}
