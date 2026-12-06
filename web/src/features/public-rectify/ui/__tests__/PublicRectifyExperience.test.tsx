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

describe("PublicRectifyExperience（移动端选人进度、部分/完全整改、新增与认领）", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		window.localStorage.clear();
	});

	it("支持口令解锁、选人页展示已整改/总数、查看驳回原因并统一提交完全整改", async () => {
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
					description: "请针对问题上传整改后照片",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
					requires_passcode: true,
					unlocked,
					unassigned_count: 1,
				});
			}
			if (url === "/api/v1/public/forms/tok-1/unlock" && method === "POST") {
				unlocked = true;
				return jsonResponse({
					id: "form-1",
					collection_mode: "assigned",
					title: "12 月消防安全隐患整改",
					description: "请针对问题上传整改后照片",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
					requires_passcode: true,
					unlocked: true,
					unassigned_count: 1,
				});
			}
			if (url === "/api/v1/public/forms/tok-1/assignees" && method === "GET") {
				return jsonResponse({
					overall: {
						total: 4,
						rectified: 2,
						partial: 1,
						pending: 0,
						rejected: 1,
						completion_rate: 50,
						state: "in_progress",
					},
					unassigned_count: 1,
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
								total: 3,
								rectified: 2,
								partial: 0,
								pending: 0,
								rejected: 1,
								completion_rate: 67,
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
						total: 3,
						rectified: 2,
						partial: 0,
						pending: 0,
						rejected: 1,
						completion_rate: 67,
						state: "in_progress",
					},
					issues: [
						{
							id: "iss-1",
							form_id: "form-1",
							assignee_id: "a-1",
							assignee_name: "张建国",
							assignee_label: "一车间",
							title: "配电箱门锁故障",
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
							title: "配电箱门锁故障",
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

		// 2. 选择姓名页：展示全表进度与每人「已整改/总数」
		await screen.findByText("你是哪一位？");
		await screen.findByText(/全表已整改 2 \/ 4/);
		await screen.findByText("已整改 2/3");
		await screen.findByText("驳回 1");
		expect(screen.getByRole("button", { name: /新增问题/ })).toBeTruthy();

		fireEvent.click(screen.getByText("张建国"));

		// 3. 个人页展示已整改/总数、问题标题、驳回原因、独立拍照/相册入口
		await screen.findByText("照片模糊请重拍正面");
		expect(screen.getByText("已整改 2 / 3")).toBeTruthy();
		expect(screen.getByText("配电箱门锁故障")).toBeTruthy();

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
					status: "rectified",
					note: "已补拍清晰正面照",
					photo_ids: ["m-rec-1"],
				},
			],
		});

		// 5. 提交成功页
		await screen.findByText("已提交 1 项整改");
	});

	it("支持选择「部分整改」并仅凭文字进度说明提交（无需强制照片）", async () => {
		const submittedBodies: unknown[] = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			const method = init?.method ?? "GET";

			if (url === "/api/v1/public/forms/tok-p") {
				return jsonResponse({
					id: "form-p",
					collection_mode: "assigned",
					title: "车间整改",
					description: "",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
					requires_passcode: false,
					unlocked: true,
					unassigned_count: 0,
				});
			}
			if (url === "/api/v1/public/forms/tok-p/assignees") {
				return jsonResponse({ items: [], unassigned_count: 0 });
			}
			if (url === "/api/v1/public/forms/tok-p/assignees/a-1/issues") {
				return jsonResponse({
					assignee: {
						id: "a-1",
						form_id: "form-p",
						name: "赵敏",
						label: "安环部",
						display_name: "赵敏（安环部）",
						sort_order: 1,
						created_at: "2026-12-05T00:00:00Z",
					},
					progress: {
						total: 1,
						rectified: 0,
						partial: 0,
						pending: 1,
						rejected: 0,
						completion_rate: 0,
						state: "not_started",
					},
					issues: [
						{
							id: "iss-p1",
							form_id: "form-p",
							assignee_id: "a-1",
							assignee_name: "赵敏",
							assignee_label: "安环部",
							title: "更换应急灯",
							description: "二楼楼梯口应急灯损坏",
							status: "pending",
							sort_order: 1,
							original_photos: [],
							rectification: null,
							created_at: "2026-12-05T00:00:00Z",
							updated_at: "2026-12-05T00:00:00Z",
						},
					],
				});
			}
			if (
				url === "/api/v1/public/forms/tok-p/assignees/a-1/rectifications" &&
				method === "POST"
			) {
				submittedBodies.push(JSON.parse(String(init?.body ?? "{}")));
				return jsonResponse({
					issues: [
						{
							id: "iss-p1",
							form_id: "form-p",
							assignee_id: "a-1",
							assignee_name: "赵敏",
							assignee_label: "安环部",
							title: "更换应急灯",
							description: "二楼楼梯口应急灯损坏",
							status: "partial",
							sort_order: 1,
							original_photos: [],
							rectification: {
								note: "已采购配件，明天安装",
								rejected_reason: "",
								rejected_at: null,
								submitted_at: "2026-12-06T09:00:00Z",
								updated_at: "2026-12-06T09:00:00Z",
								photos: [],
							},
							created_at: "2026-12-05T00:00:00Z",
							updated_at: "2026-12-06T09:00:00Z",
						},
					],
				});
			}
			return jsonResponse({}, 404);
		});

		renderWithQuery(<PublicRectifyExperience token="tok-p" initialAssigneeId="a-1" />);

		await screen.findByText("更换应急灯");
		// 默认「完全整改」下无照片不可提交
		expect(
			(screen.getByRole("button", { name: "提交整改" }) as HTMLButtonElement).disabled,
		).toBe(true);

		// 切换为「部分整改」并只填进度说明
		fireEvent.click(screen.getByRole("radio", { name: "部分整改" }));
		const noteInput = screen.getByPlaceholderText("说明当前整改进度与预计完成时间…");
		fireEvent.change(noteInput, { target: { value: "已采购配件，明天安装" } });

		fireEvent.click(screen.getByRole("button", { name: /统一提交整改/ }));

		await waitFor(() => {
			expect(submittedBodies).toHaveLength(1);
		});
		expect(submittedBodies[0]).toEqual({
			items: [
				{
					issue_id: "iss-p1",
					status: "partial",
					note: "已采购配件，明天安装",
					photo_ids: [],
				},
			],
		});
	});

	it("支持普通用户随时新增未指派问题，并在待认领池认领到自己名下", async () => {
		const createdPayloads: unknown[] = [];
		const claimedPayloads: unknown[] = [];
		let unassignedList = [
			{
				id: "iss-u1",
				form_id: "form-u",
				assignee_id: null,
				assignee_name: "",
				assignee_label: "",
				title: "走廊杂物堆放",
				description: "请及时清理纸箱",
				status: "pending",
				sort_order: 1,
				original_photos: [],
				rectification: null,
				created_at: "2026-12-06T08:00:00Z",
				updated_at: "2026-12-06T08:00:00Z",
			},
		];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			const method = init?.method ?? "GET";

			if (url === "/api/v1/public/forms/tok-u") {
				return jsonResponse({
					id: "form-u",
					collection_mode: "assigned",
					title: "日常巡检",
					description: "",
					status: "open",
					require_rectification_note: false,
					max_items_per_assignee: 0,
					max_photos_per_field: 6,
					requires_passcode: false,
					unlocked: true,
					unassigned_count: unassignedList.length,
				});
			}
			if (url === "/api/v1/public/forms/tok-u/assignees") {
				return jsonResponse({
					unassigned_count: unassignedList.length,
					items: [
						{
							assignee: {
								id: "a-1",
								form_id: "form-u",
								name: "周明",
								label: "仓储组",
								display_name: "周明（仓储组）",
								sort_order: 1,
								created_at: "2026-12-05T00:00:00Z",
							},
							progress: {
								total: 0,
								rectified: 0,
								partial: 0,
								pending: 0,
								rejected: 0,
								completion_rate: 0,
								state: "not_started",
							},
							latest_submitted_at: null,
						},
					],
				});
			}
			if (url === "/api/v1/public/forms/tok-u/assignees/a-1/issues") {
				return jsonResponse({
					assignee: {
						id: "a-1",
						form_id: "form-u",
						name: "周明",
						label: "仓储组",
						display_name: "周明（仓储组）",
						sort_order: 1,
						created_at: "2026-12-05T00:00:00Z",
					},
					progress: {
						total: 0,
						rectified: 0,
						partial: 0,
						pending: 0,
						rejected: 0,
						completion_rate: 0,
						state: "not_started",
					},
					issues: [],
				});
			}
			if (url === "/api/v1/public/forms/tok-u/unassigned" && method === "GET") {
				return jsonResponse({ items: unassignedList });
			}
			if (url === "/api/v1/public/forms/tok-u/issues" && method === "POST") {
				const body = JSON.parse(String(init?.body ?? "{}"));
				createdPayloads.push(body);
				return jsonResponse({ id: "iss-new", ...body }, 201);
			}
			if (url === "/api/v1/public/forms/tok-u/issues/iss-u1/claim" && method === "POST") {
				const body = JSON.parse(String(init?.body ?? "{}"));
				claimedPayloads.push(body);
				unassignedList = [];
				return jsonResponse({ id: "iss-u1", assignee_id: "a-1" }, 200);
			}
			return jsonResponse({}, 404);
		});

		renderWithQuery(<PublicRectifyExperience token="tok-u" initialAssigneeId="a-1" />);

		// 打开待认领池
		const poolBtn = await screen.findByRole("button", { name: /待认领（1）/ });
		fireEvent.click(poolBtn);

		await screen.findByText("走廊杂物堆放");

		// 在待认领池新增一条默认暂不指派的问题
		fireEvent.click(screen.getByRole("button", { name: /新增问题/ }));
		fireEvent.change(await screen.findByPlaceholderText("例如：东门灭火器压力不足"), {
			target: { value: "西门消防栓漏水" },
		});
		fireEvent.change(screen.getByPlaceholderText("描述具体位置、问题现象与整改要求…"), {
			target: { value: "接口渗水需检修" },
		});
		fireEvent.click(screen.getByRole("button", { name: /确认新增/ }));

		await waitFor(() => {
			expect(createdPayloads).toHaveLength(1);
		});
		expect(createdPayloads[0]).toEqual({
			assignee_id: null,
			title: "西门消防栓漏水",
			description: "接口渗水需检修",
			photo_ids: [],
		});

		// 认领原有待认领问题到自己名下
		fireEvent.click(screen.getByRole("button", { name: "认领到我名下" }));
		await waitFor(() => {
			expect(claimedPayloads).toHaveLength(1);
		});
		expect(claimedPayloads[0]).toEqual({ assignee_id: "a-1" });
	});

	it("关闭态表单展示只读提示且隐藏提交与新增问题按钮", async () => {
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
					unassigned_count: 0,
				});
			}
			if (url === "/api/v1/public/forms/tok-closed/assignees") {
				return jsonResponse({ items: [], unassigned_count: 0 });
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
						partial: 0,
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
							title: "",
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
		expect(screen.queryByRole("button", { name: /新增问题/ })).toBeNull();
	});

	it("parseAssigneePaste 兼容空格、逗号、括号并实时识别重复行", () => {
		const res = parseAssigneePaste("张建国 一车间\n赵敏,安环部\n周明（仓储组）\n张建国 一车间");
		expect(res.readyCount).toBe(3);
		expect(res.duplicateCount).toBe(1);
		expect(res.rows[0]).toMatchObject({ name: "张建国", label: "一车间", status: "ready" });
		expect(res.rows[3]).toMatchObject({ name: "张建国", label: "一车间", status: "duplicate" });
	});
});
