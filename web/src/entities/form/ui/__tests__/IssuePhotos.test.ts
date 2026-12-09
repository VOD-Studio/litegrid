import type { IssueDTO } from "@entities/form/model/types";
import { describe, expect, it } from "vitest";
import { issuePhotoUrls } from "../IssuePhotos";

const photo = (id: string) => ({
	media_id: id,
	sort_order: 0,
	width: 1536,
	height: 2048,
	thumb_url: `/media/${id}?variant=thumb`,
	full_url: `/media/${id}?variant=full`,
});

function makeIssue(origIds: string[], recIds: string[]): IssueDTO {
	return {
		id: "iss-1",
		form_id: "form-1",
		assignee_id: "a-1",
		assignee_name: "张三",
		assignee_label: "",
		title: "测试问题",
		description: "",
		status: recIds.length ? "rectified" : "pending",
		sort_order: 1,
		due_at: null,
		due_overridden: false,
		original_photos: origIds.map(photo),
		rectification: recIds.length
			? {
					note: "",
					photos: recIds.map(photo),
					submitted_at: "2026-12-09T00:00:00Z",
					rejected_reason: "",
					rejected_at: null,
					reviewed_at: null,
					updated_at: "2026-12-09T00:00:00Z",
				}
			: null,
		created_at: "2026-12-05T00:00:00Z",
		updated_at: "2026-12-05T00:00:00Z",
	};
}

describe("issuePhotoUrls", () => {
	it("只返回首屏展示的封面图（缩略图在前、首张原图在后），不预取其余附件原图", () => {
		const issue = makeIssue(["orig-1", "orig-2", "orig-3"], ["rec-1", "rec-2"]);
		expect(issuePhotoUrls(issue)).toEqual([
			"/media/orig-1?variant=thumb",
			"/media/rec-1?variant=thumb",
			"/media/orig-1?variant=full",
			"/media/rec-1?variant=full",
		]);
	});

	it("仅整改前有图时只返回该首张的缩略图与原图", () => {
		const issue = makeIssue(["orig-1", "orig-2"], []);
		expect(issuePhotoUrls(issue)).toEqual([
			"/media/orig-1?variant=thumb",
			"/media/orig-1?variant=full",
		]);
	});
});
