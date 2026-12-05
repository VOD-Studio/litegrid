import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicRectifyExperience } from "../PublicRectifyExperience";

function renderWithQuery(ui: React.ReactElement) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("PublicRectifyExperience（移动端分享填报核心流程）", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("支持口令解锁、选责任人、展示退回原因、双拍照/相册入口与提交整改", async () => {
		let unlocked = false;
		const submittedBodies: unknown[] = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			const method = init?.method ?? "GET";

			if (url === "/api/v1/public/forms/tok-1" && method === "GET") {
				return jsonResponse({
					id: "form-1",
					title: "3月安全隐患整改",
					description: "请拍照上传整改结果",
					status: "open",
					require_rectification_note: false,
					requires_passcode: true,
					unlocked,
				});
			}
			if (url === "/api/v1/public/forms/tok-1/unlock" && method === "POST") {
				unlocked = true;
				return jsonResponse({
					id: "form-1",
					title: "3月安全隐患整改",
					description: "请拍照上传整改结果",
					status: "open",
					require_rectification_note: false,
					requires_passcode: true,
					unlocked: true,
				});
			}
			if (url === "/api/v1/public/forms/tok-1/assignees" && method === "GET") {
				return jsonResponse({
					items: [
						{
							assignee: {
								id: "a-1",
								form_id: "form-1",
								name: "张伟",
								label: "一车间",
								display_name: "张伟（一车间）",
								sort_order: 1,
								created_at: "2026-12-05T00:00:00Z",
							},
							progress: {
								total: 1,
								rectified: 0,
								pending: 0,
								rejected: 1,
								completion_rate: 0,
								state: "in_progress",
							},
							latest_submitted_at: null,
						},
					],
				});
			}
			if (url === "/api/v1/public/forms/tok-1/assignees/a-1/issues" && method === "GET") {
				return jsonResponse({
					assignee: {
						id: "a-1",
						form_id: "form-1",
						name: "张伟",
						label: "一车间",
						display_name: "张伟（一车间）",
						sort_order: 1,
						created_at: "2026-12-05T00:00:00Z",
					},
					progress: {
						total: 1,
						rectified: 0,
						pending: 0,
						rejected: 1,
						completion_rate: 0,
						state: "in_progress",
					},
					issues: [
						{
							id: "iss-1",
							form_id: "form-1",
							assignee_id: "a-1",
							assignee_name: "张伟",
							assignee_label: "一车间",
							description: "配电箱门未锁闭",
							status: "rejected",
							sort_order: 1,
							original_photos: [
								{
									media_id: "m-orig",
									sort_order: 0,
									width: 800,
									height: 600,
									thumb_url:
										"/api/v1/public/forms/tok-1/media/m-orig?variant=thumb",
									full_url:
										"/api/v1/public/forms/tok-1/media/m-orig?variant=full",
								},
							],
							rectification: {
								note: "旧说明",
								rejected_reason: "照片模糊请重拍正面",
								rejected_at: "2026-12-05T01:00:00Z",
								submitted_at: "2026-12-05T00:30:00Z",
								updated_at: "2026-12-05T01:00:00Z",
								photos: [
									{
										media_id: "m-rec-1",
										sort_order: 0,
										width: 800,
										height: 600,
										thumb_url:
											"/api/v1/public/forms/tok-1/media/m-rec-1?variant=thumb",
										full_url:
											"/api/v1/public/forms/tok-1/media/m-rec-1?variant=full",
									},
								],
							},
							created_at: "2026-12-05T00:00:00Z",
							updated_at: "2026-12-05T01:00:00Z",
						},
					],
				});
			}
			if (
				url === "/api/v1/public/forms/tok-1/assignees/a-1/rectifications" &&
				method === "POST"
			) {
				submittedBodies.push(JSON.parse(String(init?.body ?? "{}")));
				return jsonResponse({ issues: [] });
			}
			return jsonResponse({ error: "NOT_FOUND", message: "not found" }, 404);
		});

		renderWithQuery(<PublicRectifyExperience token="tok-1" />);

		// 1. 口令拦截页
		const passInput = await screen.findByLabelText("访问口令");
		fireEvent.change(passInput, { target: { value: "8899" } });
		fireEvent.submit(passInput.closest("form") as HTMLFormElement);

		// 2. 选责任人
		const personBtn = await screen.findByText("张伟（一车间）");
		fireEvent.click(personBtn);

		// 3. 常驻身份条 + 退回原因 + 独立拍照/相册 input
		await screen.findByText("当前身份：张伟（一车间）");
		expect(screen.getByText(/照片模糊请重拍正面/)).toBeTruthy();

		const cameraInput = screen.getByLabelText("拍照上传输入") as HTMLInputElement;
		const albumInput = screen.getByLabelText("相册选择输入") as HTMLInputElement;
		expect(cameraInput.getAttribute("capture")).toBe("environment");
		expect(albumInput.getAttribute("capture")).toBeNull();
		expect(albumInput.multiple).toBe(true);

		// 4. 更新说明后点击全表单唯一底部提交按钮
		const noteArea = screen.getByLabelText(/整改说明/);
		fireEvent.change(noteArea, { target: { value: "已补拍清晰正面照" } });
		fireEvent.click(screen.getByRole("button", { name: /提交整改/ }));

		await waitFor(() => {
			expect(submittedBodies).toHaveLength(1);
		});
		expect(submittedBodies[0]).toEqual({
			items: [
				{
					issue_id: "iss-1",
					note: "已补拍清晰正面照",
					photo_ids: ["m-rec-1"],
				},
			],
		});
	});

	it("关闭态表单展示只读提示且隐藏提交按钮", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/public/forms/tok-closed") {
				return jsonResponse({
					id: "form-c",
					title: "已截止表单",
					description: "",
					status: "closed",
					require_rectification_note: false,
					requires_passcode: false,
					unlocked: true,
				});
			}
			if (url === "/api/v1/public/forms/tok-closed/assignees") {
				return jsonResponse({ items: [] });
			}
			if (url === "/api/v1/public/forms/tok-closed/assignees/a-1/issues") {
				return jsonResponse({
					assignee: {
						id: "a-1",
						form_id: "form-c",
						name: "李四",
						label: "",
						display_name: "李四",
						sort_order: 1,
						created_at: "2026-12-05T00:00:00Z",
					},
					progress: {
						total: 1,
						rectified: 1,
						pending: 0,
						rejected: 0,
						completion_rate: 100,
						state: "completed",
					},
					issues: [
						{
							id: "iss-c",
							form_id: "form-c",
							assignee_id: "a-1",
							assignee_name: "李四",
							assignee_label: "",
							description: "通道杂物清理",
							status: "rectified",
							sort_order: 1,
							original_photos: [],
							rectification: null,
							created_at: "2026-12-05T00:00:00Z",
							updated_at: "2026-12-05T00:00:00Z",
						},
					],
				});
			}
			return jsonResponse({}, 404);
		});

		renderWithQuery(<PublicRectifyExperience token="tok-closed" initialAssigneeId="a-1" />);
		await screen.findByText("该表单已关闭收集");
		expect(screen.queryByRole("button", { name: /提交整改/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /更新整改/ })).toBeNull();
	});
});
