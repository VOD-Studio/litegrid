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

// 生成带几何色块的示范照片，便于直观区分管理员下发的现场原图（红/橙）与员工整改后照片（绿/蓝）。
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

	// 1. 主示范表单（管理员统一配置问题并下发给全部责任人，免口令方便直接体验）
	const mainTitle = "12 月消防安全隐患整改"
	var mainForm *form.Form
	if found, ok := existingByTitle[mainTitle]; ok {
		mainForm = found.Form
		fmt.Printf("示范表单「%s」已存在，跳过重复创建。\n", mainTitle)
	} else {
		mainForm, err = container.FormService.CreateForm(ctx, appform.CreateFormInput{
			CollectionMode:           form.CollectionModeAssigned,
			Title:                    mainTitle,
			Description:              "请在手机上选择自己的姓名，逐项核对管理员下发的隐患问题并上传整改后照片，完成后在底部统一提交。",
			Status:                   form.FormStatusOpen,
			RequireRectificationNote: false,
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

		orig1 := upload("firebox_before.jpg", color.RGBA{254, 226, 226, 255}, color.RGBA{220, 38, 38, 255})
		orig2 := upload("exit_before.jpg", color.RGBA{255, 237, 213, 255}, color.RGBA{234, 88, 12, 255})
		orig3 := upload("panel_before.jpg", color.RGBA{254, 243, 199, 255}, color.RGBA{217, 119, 6, 255})
		fixed1 := upload("fixed_green.jpg", color.RGBA{209, 250, 229, 255}, color.RGBA{16, 185, 129, 255})
		fixed2 := upload("fixed_blue.jpg", color.RGBA{219, 234, 254, 255}, color.RGBA{37, 99, 235, 255})

		// 管理员一次性向全部 6 位责任人下发 2 条共用隐患问题
		_, err = container.FormService.CreateIssuesBatch(ctx, mainForm.ID, appform.CreateIssuesBatchInput{
			TargetScope: "all",
			Issues: []appform.BatchIssueItemInput{
				{
					Description: "消防栓箱门无法完全闭合且周边堆放杂物，请清理并修复门扣后拍全景照",
					PhotoIDs:    []uuid.UUID{orig1},
				},
				{
					Description: "安全出口指示灯与消防通道黄线区域核查，请确保通电常亮、通道无占道",
					PhotoIDs:    []uuid.UUID{orig2},
				},
			},
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "批量下发共用问题失败: %v\n", err)
			os.Exit(1)
		}

		// 给张建国（一车间）额外指派 1 条专属问题
		_, _ = container.FormService.CreateIssue(ctx, mainForm.ID, appform.CreateIssueInput{
			AssigneeID:  &assignees[0].ID,
			Description: "一车间北侧配电箱门未锁闭且下方堆放纸箱，请清空并加锁",
			PhotoIDs:    []uuid.UUID{orig3},
		})

		// 模拟真实提交与复核状态：
		// 张建国：提交 2 项（其中 1 项被驳回）、1 项待整改
		if _, _, issList, err := container.PublicService.GetAssigneeIssues(ctx, mainForm.ShareToken, "", assignees[0].ID); err == nil && len(issList) >= 2 {
			_, _ = container.PublicService.SubmitRectifications(ctx, mainForm.ShareToken, "", assignees[0].ID, []apppub.SubmitItem{
				{IssueID: issList[0].ID, Note: "已清理周边杂物并更换不锈钢门扣", PhotoIDs: []uuid.UUID{fixed1}},
				{IssueID: issList[1].ID, Note: "已更换指示灯电源并清空通道", PhotoIDs: []uuid.UUID{fixed2}},
			})
			_, _ = container.FormService.RejectIssue(ctx, mainForm.ID, issList[1].ID, "整改后照片反光较重，请补拍正面清晰通电绿灯照片")
		}
		// 赵敏 & 周明：全部 2 项已提交完成
		for _, idx := range []int{1, 2} {
			if _, _, issList, err := container.PublicService.GetAssigneeIssues(ctx, mainForm.ShareToken, "", assignees[idx].ID); err == nil && len(issList) >= 2 {
				_, _ = container.PublicService.SubmitRectifications(ctx, mainForm.ShareToken, "", assignees[idx].ID, []apppub.SubmitItem{
					{IssueID: issList[0].ID, Note: "已完成整改并复核合格", PhotoIDs: []uuid.UUID{fixed1}},
					{IssueID: issList[1].ID, Note: "通道已恢复畅通，指示灯常亮", PhotoIDs: []uuid.UUID{fixed2}},
				})
			}
		}
		// 李雪：完成 1 项，剩 1 项待整改
		if _, _, issList, err := container.PublicService.GetAssigneeIssues(ctx, mainForm.ShareToken, "", assignees[3].ID); err == nil && len(issList) >= 1 {
			_, _ = container.PublicService.SubmitRectifications(ctx, mainForm.ShareToken, "", assignees[3].ID, []apppub.SubmitItem{
				{IssueID: issList[0].ID, Note: "已清理完毕", PhotoIDs: []uuid.UUID{fixed1}},
			})
		}
		// 陈强、王芳：尚未提交（待整改）
	}

	fmt.Printf("示范数据准备完成！\n")
	if mainForm != nil {
		fmt.Printf("- 主示范表单: %s (%s)\n", mainForm.Title, mainForm.ID)
		fmt.Printf("- 后台管理地址: http://localhost:5173/admin/forms/%s\n", mainForm.ID)
		fmt.Printf("- 移动端分享链接: http://localhost:5173/f/%s\n", mainForm.ShareToken)
	}
}
