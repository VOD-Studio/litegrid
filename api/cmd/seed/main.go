package main

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"os"

	"github.com/google/uuid"

	"litegrid-api/internal/app"
	appform "litegrid-api/internal/application/form"
	apppub "litegrid-api/internal/application/publicform"
	"litegrid-api/internal/domain/form"
	"litegrid-api/internal/infrastructure/config"
)

// 生成带几何色块的示范照片，便于直观区分现场问题图（红/橙）与整改后照片（绿/蓝）。
func makeDemoJPEG(bg, accent color.RGBA) []byte {
	w, h := 900, 640
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := bg
			if x < 24 || x >= w-24 || y < 24 || y >= h-24 {
				c = accent
			} else if x > 140 && x < w-140 && y > 170 && y < h-170 && ((x/44+y/44)%2 == 0) {
				c = accent
			}
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85})
	return buf.Bytes()
}

func main() {
	ctx := context.Background()
	cfg := config.Load()

	container, err := app.NewContainer(ctx, cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "初始化容器失败: %v\n", err)
		os.Exit(1)
	}
	defer container.Close()

	admins, err := container.AuthService.ListAdmins(ctx)
	if err != nil || len(admins) == 0 {
		fmt.Fprintf(os.Stderr, "查询管理员失败: %v\n", err)
		os.Exit(1)
	}
	adminID := admins[0].ID

	existing, _ := container.FormService.ListForms(ctx, form.FormListFilter{})
	existingByTitle := make(map[string]*form.FormSummary, len(existing))
	for _, s := range existing {
		existingByTitle[s.Form.Title] = s
	}

	// 1. 主示范表单（self_report 模式，对应设计图「12 月消防隐患整改」，免口令方便直接体验）
	const mainTitle = "12 月消防隐患整改"
	var mainForm *form.Form
	if found, ok := existingByTitle[mainTitle]; ok {
		mainForm = found.Form
		fmt.Printf("示范表单「%s」已存在，跳过重复创建。\n", mainTitle)
	} else {
		mainForm, err = container.FormService.CreateForm(ctx, appform.CreateFormInput{
			CollectionMode:           form.CollectionModeSelfReport,
			Title:                    mainTitle,
			Description:              "请各位责任人对照本周检查问题逐项上传整改前现场照片与整改后照片，每人可一次性添加多项整改并统一提交。",
			Status:                   form.FormStatusOpen,
			RequireRectificationNote: false,
			MaxItemsPerAssignee:      0,
			MaxPhotosPerField:        6,
			CreatedBy:                adminID,
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "创建示范表单失败: %v\n", err)
			os.Exit(1)
		}

		assignees, _, err := container.FormService.BatchPasteAssignees(
			ctx,
			mainForm.ID,
			"张建国 一车间\n赵敏 安环部\n周明 仓储组\n李雪 质检部\n陈强 二车间\n王芳 动力班",
		)
		if err != nil {
			fmt.Fprintf(os.Stderr, "导入示范名单失败: %v\n", err)
			os.Exit(1)
		}

		upload := func(name string, bg, accent color.RGBA) uuid.UUID {
			mf, uploadErr := container.MediaService.UploadImage(ctx, mainForm.ID, name, bytes.NewReader(makeDemoJPEG(bg, accent)))
			if uploadErr != nil {
				fmt.Fprintf(os.Stderr, "上传示范照片失败: %v\n", uploadErr)
				os.Exit(1)
			}
			return mf.ID
		}

		b1 := upload("firebox_before.jpg", color.RGBA{254, 226, 226, 255}, color.RGBA{220, 38, 38, 255})
		a1 := upload("firebox_after.jpg", color.RGBA{209, 250, 229, 255}, color.RGBA{16, 185, 129, 255})
		b2 := upload("exit_before.jpg", color.RGBA{255, 237, 213, 255}, color.RGBA{234, 88, 12, 255})
		a2 := upload("exit_after.jpg", color.RGBA{219, 234, 254, 255}, color.RGBA{37, 99, 235, 255})
		b3 := upload("panel_before.jpg", color.RGBA{254, 243, 199, 255}, color.RGBA{217, 119, 6, 255})
		a3 := upload("panel_after.jpg", color.RGBA{220, 252, 231, 255}, color.RGBA{22, 163, 74, 255})

		// 张建国提交 3 项，其中第 2 项被管理员驳回
		zjgIssues, err := container.PublicService.CreateSelfReportSubmissions(ctx, mainForm.ShareToken, "", assignees[0].ID, []apppub.SelfReportItem{
			{
				Description:           "3 号楼东侧消防栓箱门无法完全闭合，门扣锈蚀变形",
				OriginalPhotoIDs:      []uuid.UUID{b1},
				RectificationPhotoIDs: []uuid.UUID{a1},
				Note:                  "已更换 304 不锈钢门扣并测试启闭顺畅",
			},
			{
				Description:           "二楼东出口安全指示灯闪烁故障，亮度不足",
				OriginalPhotoIDs:      []uuid.UUID{b2},
				RectificationPhotoIDs: []uuid.UUID{a2},
				Note:                  "已更换指示灯电源模块",
			},
			{
				Description:           "一车间北侧配电箱下方堆放纸箱，存在消防隐患",
				OriginalPhotoIDs:      []uuid.UUID{b3},
				RectificationPhotoIDs: []uuid.UUID{a3},
				Note:                  "纸箱已清空移至物料区，地面重新划线",
			},
		})
		if err == nil && len(zjgIssues) >= 2 {
			_, _ = container.FormService.RejectIssue(ctx, mainForm.ID, zjgIssues[1].ID, "整改后照片反光较重，请补拍正面清晰通电绿灯照片")
		}

		// 赵敏提交 2 项，其中 1 项被驳回
		zmIssues, err := container.PublicService.CreateSelfReportSubmissions(ctx, mainForm.ShareToken, "", assignees[1].ID, []apppub.SelfReportItem{
			{
				Description:           "危化品暂存柜防静电接地夹脱落",
				OriginalPhotoIDs:      []uuid.UUID{b1},
				RectificationPhotoIDs: []uuid.UUID{a1},
				Note:                  "已重新紧固接地夹并测阻值合格",
			},
			{
				Description:           "安环部走廊干粉灭火器压力表指针接近黄区",
				OriginalPhotoIDs:      []uuid.UUID{b3},
				RectificationPhotoIDs: []uuid.UUID{a3},
				Note:                  "已更换全新 4kg 干粉灭火器",
			},
		})
		if err == nil && len(zmIssues) >= 2 {
			_, _ = container.FormService.RejectIssue(ctx, mainForm.ID, zmIssues[1].ID, "需补拍灭火器压力表近景特写以确认绿区达标")
		}

		// 周明 & 李雪各提交 2 项（全部已提交）
		_, _ = container.PublicService.CreateSelfReportSubmissions(ctx, mainForm.ShareToken, "", assignees[2].ID, []apppub.SelfReportItem{
			{
				Description:           "仓储区 A3 通道货物超黄线堆放",
				OriginalPhotoIDs:      []uuid.UUID{b2},
				RectificationPhotoIDs: []uuid.UUID{a2},
				Note:                  "已全部码放回货架区，通道恢复 2.5m 净宽",
			},
			{
				Description:           "装卸区卷帘门下方防撞警示条脱落",
				OriginalPhotoIDs:      []uuid.UUID{b3},
				RectificationPhotoIDs: []uuid.UUID{a3},
				Note:                  "已重新粘贴反光警示条",
			},
		})
		_, _ = container.PublicService.CreateSelfReportSubmissions(ctx, mainForm.ShareToken, "", assignees[3].ID, []apppub.SelfReportItem{
			{
				Description:           "质检实验室排风柜插线板未离地固定",
				OriginalPhotoIDs:      []uuid.UUID{b1},
				RectificationPhotoIDs: []uuid.UUID{a1},
				Note:                  "已壁挂固定并加装漏电保护",
			},
		})
		// 陈强、王芳保持未提交状态，展示「未提交 2 人」效果
	}

	// 2. 草稿表单示范（便于体验「继续设置」4 步向导）
	const draftTitle = "2026 Q1 车间 6S 现场巡检整改"
	if _, ok := existingByTitle[draftTitle]; !ok {
		draftForm, err := container.FormService.CreateForm(ctx, appform.CreateFormInput{
			CollectionMode:           form.CollectionModeSelfReport,
			Title:                    draftTitle,
			Description:              "各班组长围绕定置定位、标识清晰、线缆规范进行自查整改。",
			Status:                   form.FormStatusDraft,
			RequireRectificationNote: false,
			MaxItemsPerAssignee:      5,
			MaxPhotosPerField:        6,
			CreatedBy:                adminID,
		})
		if err == nil {
			_, _, _ = container.FormService.BatchPasteAssignees(ctx, draftForm.ID, "孙涛 一车间\n钱磊 二车间\n吴刚 机修班")
		}
	}

	// 3. 已关闭表单示范
	const closedTitle = "11 月配电室专项安全复查"
	if _, ok := existingByTitle[closedTitle]; !ok {
		closedForm, err := container.FormService.CreateForm(ctx, appform.CreateFormInput{
			CollectionMode:           form.CollectionModeSelfReport,
			Title:                    closedTitle,
			Description:              "11 月配电室绝缘垫、防鼠板与巡检记录整改归档。",
			Status:                   form.FormStatusClosed,
			RequireRectificationNote: true,
			MaxItemsPerAssignee:      0,
			MaxPhotosPerField:        6,
			CreatedBy:                adminID,
		})
		if err == nil {
			_, _, _ = container.FormService.BatchPasteAssignees(ctx, closedForm.ID, "王芳 动力班\n刘洋 电气组")
		}
	}

	fmt.Printf("示范数据准备完成！\n")
	if mainForm != nil {
		fmt.Printf("- 主示范表单: %s (%s)\n", mainForm.Title, mainForm.ID)
		fmt.Printf("- 后台管理地址: http://localhost:5173/admin/forms/%s\n", mainForm.ID)
		fmt.Printf("- 移动端分享链接: http://localhost:5173/f/%s\n", mainForm.ShareToken)
	}
}
