import { parseAssigneePaste } from "@shared/lib/assignee-parser";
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

describe("PublicRectifyExperience（管理员配置问题 -> 移动端选人统一提交）", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		window.localStorage.clear();
	});

	it("支持口令解锁、选姓名、查看管理员下发的问题与驳回原因、底部统一提交与成功页（无员工新增问题入口）", async () => {
		let unlocked = false;
		const submittedBodies: unknown[] = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			const method = init?.method ?? "GET";

			if (url === "/api/v1/public/forms/tok-1" && method === "GET") {
				return jsonResponse({
					id: "form-1",
					collection_mode: "assigned",
					title: "12 月消防安全隐患整改",
					description: "请针对管理员下发的问题上传整改后照片",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
					requires_passcode: true,
					unlocked,
				});
			}
			if (url === "/api/v1/public/forms/tok-1/unlock" && method === "POST") {
				unlocked = true;
				return jsonResponse({
					id: "form-1",
					collection_mode: "assigned",
					title: "12 月消防安全隐患整改",
					description: "请针对管理员下发的问题上传整改后照片",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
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
								name: "张建国",
								label: "一车间",
								display_name: "张建国（一车间）",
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
						name: "张建国",
						label: "一车间",
						display_name: "张建国（一车间）",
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
							assignee_name: "张建国",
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
				return jsonResponse({
					issues: [
						{
							id: "iss-1",
							form_id: "form-1",
							assignee_id: "a-1",
							assignee_name: "张建国",
							assignee_label: "一车间",
							description: "配电箱门未锁闭",
							status: "rectified",
							sort_order: 1,
							original_photos: [],
							rectification: {
								note: "已补拍清晰正面照",
								rejected_reason: "",
								rejected_at: null,
								submitted_at: "2026-12-05T02:00:00Z",
								updated_at: "2026-12-05T02:00:00Z",
								photos: [
									{
										media_id: "m-rec-1",
										sort_order: 0,
										width: 800,
										height: 600,
										thumb_url: "",
										full_url: "",
									},
								],
							},
							created_at: "2026-12-05T00:00:00Z",
							updated_at: "2026-12-05T02:00:00Z",
						},
					],
				});
			}
			return jsonResponse({ error: "NOT_FOUND", message: "not found" }, 404);
		});

		renderWithQuery(<PublicRectifyExperience token="tok-1" />);

		// 1. 口令验证
		const passInput = await screen.findByLabelText("访问口令");
		fireEvent.change(passInput, { target: { value: "8899" } });
		fireEvent.submit(passInput.closest("form") as HTMLFormElement);

		// 2. 选择姓名
		await screen.findByText("你是哪一位？");
		const personBtn = await screen.findByText("张建国");
		fireEvent.click(personBtn);

		// 3. 展示管理员配置的问题、驳回原因，且不存在员工自主新增问题入口
		await screen.findByText("照片模糊请重拍正面");
		expect(screen.queryByRole("button", { name: /新增整改/ })).toBeNull();

		// 独立拍照/相册入口
		const cameraInput = screen.getByLabelText("拍照上传输入") as HTMLInputElement;
		const albumInput = screen.getByLabelText("相册选择输入") as HTMLInputElement;
		expect(cameraInput.getAttribute("capture")).toBe("environment");
		expect(albumInput.getAttribute("capture")).toBeNull();
		expect(albumInput.multiple).toBe(true);

		// 4. 修改整改说明后通过底部唯一按钮统一提交
		const noteArea = screen.getByPlaceholderText("简要说明已采取的整改措施…");
		fireEvent.change(noteArea, { target: { value: "已补拍清晰正面照" } });
		fireEvent.click(screen.getByRole("button", { name: /统一提交整改/ }));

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

		// 5. 提交成功页
		await screen.findByText("已提交 1 项整改");
	});

	it("关闭态表单展示只读提示且隐藏提交按钮", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/public/forms/tok-closed") {
				return jsonResponse({
					id: "form-c",
					collection_mode: "assigned",
					title: "已截止表单",
					description: "",
					status: "closed",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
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
		await screen.findByText(/该表单已关闭收集/);
		expect(screen.queryByRole("button", { name: /提交整改/ })).toBeNull();
	});

	it("parseAssigneePaste 兼容空格、逗号、括号并实时识别重复行", () => {
		const res = parseAssigneePaste("张建国 一车间\n赵敏,安环部\n周明（仓储组）\n张建国 一车间");
		expect(res.readyCount).toBe(3);
		expect(res.duplicateCount).toBe(1);
		expect(res.rows[0]).toMatchObject({ name: "张建国", label: "一车间", status: "ready" });
		expect(res.rows[3]).toMatchObject({ name: "张建国", label: "一车间", status: "duplicate" });
	});
});
