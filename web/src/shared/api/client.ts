/**
 * 统一 HTTP API 错误类型，映射后端 DomainError 与 validator 校验信封。
 */
export class ApiError extends Error {
	readonly status: number;
	readonly code: string;
	readonly details?: Record<string, string[]>;
	readonly requestId?: string;

	constructor(
		status: number,
		code: string,
		message: string,
		details?: Record<string, string[]>,
		requestId?: string,
	) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.code = code;
		this.details = details;
		this.requestId = requestId;
	}
}

interface ErrorEnvelope {
	error?: string;
	message?: string;
	details?: Record<string, string[]>;
	request_id?: string;
}

/**
 * 通用 JSON 请求封装，自动携带 HttpOnly Cookie 并归一化后端错误信封。
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
		headers.set("Content-Type", "application/json");
	}

	const resp = await fetch(path, {
		...init,
		headers,
		credentials: "include",
	});

	if (resp.status === 204) {
		return undefined as T;
	}

	const text = await resp.text();
	let data: unknown = null;
	if (text) {
		try {
			data = JSON.parse(text);
		} catch {
			data = null;
		}
	}

	if (!resp.ok) {
		const env = (data ?? {}) as ErrorEnvelope;
		throw new ApiError(
			resp.status,
			env.error ?? "HTTP_ERROR",
			env.message ?? `请求失败 (${resp.status})`,
			env.details,
			env.request_id,
		);
	}

	return data as T;
}

/**
 * 带上传进度的图片 multipart 上传封装，支持弱网实时百分比反馈。
 */
export function uploadMultipartWithProgress<T>(
	path: string,
	file: File | Blob,
	filename: string,
	onProgress?: (percent: number) => void,
): Promise<T> {
	const formData = new FormData();
	formData.append("file", file, filename);

	// 测试环境无 XMLHttpRequest upload 支持时直接回退到 fetch
	if (typeof XMLHttpRequest === "undefined") {
		return apiRequest<T>(path, { method: "POST", body: formData });
	}

	return new Promise<T>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", path, true);
		xhr.withCredentials = true;

		if (xhr.upload && onProgress) {
			xhr.upload.onprogress = (evt) => {
				if (evt.lengthComputable && evt.total > 0) {
					onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
				}
			};
		}

		xhr.onload = () => {
			let parsed: unknown = null;
			if (xhr.responseText) {
				try {
					parsed = JSON.parse(xhr.responseText);
				} catch {
					parsed = null;
				}
			}
			if (xhr.status >= 200 && xhr.status < 300) {
				onProgress?.(100);
				resolve(parsed as T);
				return;
			}
			const env = (parsed ?? {}) as ErrorEnvelope;
			reject(
				new ApiError(
					xhr.status,
					env.error ?? "UPLOAD_FAILED",
					env.message ?? `图片上传失败 (${xhr.status})`,
					env.details,
					env.request_id,
				),
			);
		};

		xhr.onerror = () => {
			reject(new ApiError(0, "NETWORK_ERROR", "网络异常，图片上传中断，请点击重试"));
		};

		xhr.send(formData);
	});
}
