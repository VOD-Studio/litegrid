import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetPreloadStateForTest, ProgressiveImage, preloadImages } from "../ProgressiveImage";

interface FakeImage {
	src: string;
	decoding: string;
	fetchPriority: string;
	onload: (() => void) | null;
	onerror: (() => void) | null;
}

describe("ProgressiveImage 与 preloadImages", () => {
	const created: FakeImage[] = [];
	const OriginalImage = globalThis.Image;

	beforeEach(() => {
		vi.useFakeTimers();
		created.length = 0;
		__resetPreloadStateForTest();
		globalThis.Image = class MockImage {
			decoding = "";
			fetchPriority = "";
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			private _src = "";
			constructor() {
				created.push(this);
			}
			get src() {
				return this._src;
			}
			set src(val: string) {
				this._src = val;
			}
		} as unknown as typeof Image;
	});

	afterEach(() => {
		__resetPreloadStateForTest();
		globalThis.Image = OriginalImage;
		vi.useRealTimers();
	});

	it("缩略图标记高优先级，前景原图加载期间暂停后台预取，完成后再低优先级串行预取", () => {
		render(
			<ProgressiveImage
				src="/media/cur?variant=full"
				thumbSrc="/media/cur?variant=thumb"
				alt="当前原图"
			/>,
		);

		const thumb = document.querySelector('img[src="/media/cur?variant=thumb"]');
		expect(thumb?.getAttribute("fetchpriority")).toBe("high");

		preloadImages([
			"/media/n1?variant=thumb",
			"/media/n1?variant=full",
			"/media/n2?variant=thumb",
		]);

		// 前景原图未完成时，即便过了空闲延迟也不得发起后台预取
		act(() => {
			vi.advanceTimersByTime(500);
		});
		expect(created).toHaveLength(0);

		// 前景原图完成加载后，空闲延迟结束才发起第 1 张低优先级预取
		fireEvent.load(screen.getByAltText("当前原图"));
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(created).toHaveLength(1);
		expect(created[0].src).toBe("/media/n1?variant=thumb");
		expect(created[0].fetchPriority).toBe("low");

		// 第 1 张完成后才开始第 2 张（串行，不并发打满带宽）
		act(() => {
			created[0].onload?.();
		});
		expect(created).toHaveLength(2);
		expect(created[1].src).toBe("/media/n1?variant=full");
		expect(created[1].fetchPriority).toBe("low");

		// 第 2 张失败时不会污染已预取缓存，并继续预取第 3 张
		act(() => {
			created[1].onerror?.();
		});
		expect(created).toHaveLength(3);
		expect(created[2].src).toBe("/media/n2?variant=thumb");

		act(() => {
			created[2].onload?.();
		});

		// 再次请求同样列表时：已成功的跳过，之前失败的允许重试
		preloadImages([
			"/media/n1?variant=thumb",
			"/media/n1?variant=full",
			"/media/n2?variant=thumb",
		]);
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(created).toHaveLength(4);
		expect(created[3].src).toBe("/media/n1?variant=full");
	});

	it("调用取消函数或切换队列时会丢弃未开始的待预取项", () => {
		const cancel = preloadImages(["/media/a?variant=full", "/media/b?variant=full"]);
		cancel();
		act(() => {
			vi.advanceTimersByTime(500);
		});
		expect(created).toHaveLength(0);

		preloadImages(["/media/a?variant=full", "/media/b?variant=full"]);
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(created).toHaveLength(1);
		expect(created[0].src).toBe("/media/a?variant=full");

		// 切换到新的预取列表，旧队列中未开始的 b 应被替换
		preloadImages(["/media/c?variant=full"]);
		act(() => {
			created[0].onload?.();
		});
		expect(created).toHaveLength(2);
		expect(created[1].src).toBe("/media/c?variant=full");
	});

	it("前景图卸载或加载出错后仍会释放前景占用，不永久阻塞后续预取", () => {
		const { unmount } = render(
			<ProgressiveImage src="/media/broken?variant=full" alt="损坏图" />,
		);
		preloadImages(["/media/next?variant=thumb"]);
		act(() => {
			vi.advanceTimersByTime(300);
		});
		expect(created).toHaveLength(0);

		unmount();
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(created).toHaveLength(1);
		expect(created[0].src).toBe("/media/next?variant=thumb");

		act(() => {
			created[0].onload?.();
		});

		render(<ProgressiveImage src="/media/fail?variant=full" alt="失败图" />);
		preloadImages(["/media/after-fail?variant=thumb"]);
		act(() => {
			vi.advanceTimersByTime(300);
		});
		expect(created).toHaveLength(1);

		fireEvent.error(screen.getByAltText("失败图"));
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(created).toHaveLength(2);
		expect(created[1].src).toBe("/media/after-fail?variant=thumb");
	});
});
