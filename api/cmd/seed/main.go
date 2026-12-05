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

// 生成带色块和边框的示范图片，便于直观区分原图（红/橙）与整改图（绿/蓝）。
func makeDemoJPEG(bg, accent color.RGBA) []byte {
	w, h := 900, 640
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := bg
			if x < 28 || x >= w-28 || y < 28 || y >= h-28 {
				c = accent
			} else if x > 140 && x < w-140 && y > 180 && y < h-180 && ((x/40+y/40)%2 == 0) {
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

	// 创建示范整改表单（open 状态，免口令方便直接体验）
	demoForm, err := container.FormService.CreateForm(ctx, appform.CreateFormInput{
		Title:                    "示范：12月厂区安全隐患整改收集",
		Description:              "请在手机上选择自己的姓名，核对现场问题原图后拍照上传整改结果，底部统一点击「提交整改」。",
		Status:                   form.FormStatusOpen,
		RequireRectificationNote: false,
		CreatedBy:                adminID,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "创建示范表单失败: %v\n", err)
		os.Exit(1)
	}

	// 导入 4 位示范责任人（含同名区分标签）
	assignees, _, err := container.FormService.BatchPasteAssignees(
		ctx,
		demoForm.ID,
		"张伟（一车间）\n张伟（二车间）\n李四（质检部）\n王五（仓储组）",
	)
	if err != nil {
		fmt.Fprintf(os.Stderr, "导入示范名单失败: %v\n", err)
		os.Exit(1)
	}

	// 上传示范原图与整改图
	origPhoto1, err := container.MediaService.UploadImage(ctx, demoForm.ID, "defect_powerbox.jpg", bytes.NewReader(makeDemoJPEG(color.RGBA{254, 226, 226, 255}, color.RGBA{220, 38, 38, 255})))
	if err != nil {
		fmt.Fprintf(os.Stderr, "上传示范图 1 失败: %v\n", err)
		os.Exit(1)
	}
	origPhoto2, err := container.MediaService.UploadImage(ctx, demoForm.ID, "defect_aisle.jpg", bytes.NewReader(makeDemoJPEG(color.RGBA{255, 237, 213, 255}, color.RGBA{234, 88, 12, 255})))
	if err != nil {
		fmt.Fprintf(os.Stderr, "上传示范图 2 失败: %v\n", err)
		os.Exit(1)
	}
	fixedPhoto1, err := container.MediaService.UploadImage(ctx, demoForm.ID, "fixed_ok.jpg", bytes.NewReader(makeDemoJPEG(color.RGBA{209, 250, 229, 255}, color.RGBA{16, 185, 129, 255})))
	if err != nil {
		fmt.Fprintf(os.Stderr, "上传示范整改图失败: %v\n", err)
		os.Exit(1)
	}

	// 1. 向全部 4 位责任人批量下发 2 条通用隐患问题
	_, err = container.FormService.CreateIssuesBatch(ctx, demoForm.ID, appform.CreateIssuesBatchInput{
		TargetScope: "all",
		Issues: []appform.BatchIssueItemInput{
			{Description: "通用检查：配电箱门未锁闭且下方堆放纸箱，请清理并上锁后拍照反馈", PhotoIDs: []uuid.UUID{origPhoto1.ID}},
			{Description: "通用检查：消防通道黄线区域存在临时占道物品，请恢复畅通并拍全景照", PhotoIDs: []uuid.UUID{origPhoto2.ID}},
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "批量下发通用问题失败: %v\n", err)
		os.Exit(1)
	}

	// 2. 给「张伟（一车间）」额外加 1 条专属问题
	zw1 := assignees[0]
	_, err = container.FormService.CreateIssue(ctx, demoForm.ID, appform.CreateIssueInput{
		AssigneeID:  &zw1.ID,
		Description: "专属问题：1号冲压机防护挡板螺丝松动，请紧固并贴检验标签",
		PhotoIDs:    []uuid.UUID{origPhoto1.ID},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "创建专属问题失败: %v\n", err)
		os.Exit(1)
	}

	// 3. 模拟真实进度：
	//    - 李四（质检部）：全部 2 条已整改（100% 已完成）
	//    - 张伟（一车间）：第 1 条已整改、第 2 条已退回重改、第 3 条待整改（进行中）
	//    - 张伟（二车间）& 王五（仓储组）：未开始
	lisi := assignees[2]
	_, _, lisiIssues, err := container.PublicService.GetAssigneeIssues(ctx, demoForm.ShareToken, "", lisi.ID)
	if err == nil && len(lisiIssues) >= 2 {
		_, _ = container.PublicService.SubmitRectifications(ctx, demoForm.ShareToken, "", lisi.ID, []apppub.SubmitItem{
			{IssueID: lisiIssues[0].ID, Note: "纸箱已清走并重新加装门锁", PhotoIDs: []uuid.UUID{fixedPhoto1.ID}},
			{IssueID: lisiIssues[1].ID, Note: "通道已清空恢复畅通", PhotoIDs: []uuid.UUID{fixedPhoto1.ID}},
		})
	}

	_, _, zw1Issues, err := container.PublicService.GetAssigneeIssues(ctx, demoForm.ShareToken, "", zw1.ID)
	if err == nil && len(zw1Issues) >= 2 {
		_, _ = container.PublicService.SubmitRectifications(ctx, demoForm.ShareToken, "", zw1.ID, []apppub.SubmitItem{
			{IssueID: zw1Issues[0].ID, Note: "已清理杂物并锁闭配电箱", PhotoIDs: []uuid.UUID{fixedPhoto1.ID}},
			{IssueID: zw1Issues[1].ID, Note: "已移走纸箱", PhotoIDs: []uuid.UUID{fixedPhoto1.ID}},
		})
		_, _ = container.FormService.RejectIssue(ctx, demoForm.ID, zw1Issues[1].ID, "照片只拍到局部，请补拍消防通道整条走廊全景")
	}

	fmt.Printf("示范数据已创建成功！\n")
	fmt.Printf("- 表单 ID: %s\n", demoForm.ID)
	fmt.Printf("- 表单标题: %s\n", demoForm.Title)
	fmt.Printf("- 后台管理地址: http://localhost:5173/admin/forms/%s\n", demoForm.ID)
	fmt.Printf("- 移动端分享链接: http://localhost:5173/f/%s\n", demoForm.ShareToken)
}
