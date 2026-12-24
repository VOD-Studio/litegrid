import { toast } from "sonner";

/** 复制文本到剪贴板并弹出轻提示（自动兼容无 navigator.clipboard 的降级场景） */
export async function copyText(text: string, label = "链接"): Promise<void> {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
		} else {
			const el = document.createElement("textarea");
			el.value = text;
			el.style.position = "fixed";
			el.style.opacity = "0";
			document.body.appendChild(el);
			el.select();
			document.execCommand("copy");
			el.remove();
		}
		toast.success(`已复制${label}`);
	} catch {
		toast.error(`复制${label}失败，请手动复制`);
	}
}
