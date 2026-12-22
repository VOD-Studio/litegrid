package form

import (
	"bytes"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestBuildAndParseMembersTemplateXLSX(t *testing.T) {
	raw, err := BuildMembersTemplateXLSX()
	if err != nil {
		t.Fatalf("BuildMembersTemplateXLSX failed: %v", err)
	}
	assignees, usernames, err := ParseMembersFromXLSX(bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("ParseMembersFromXLSX failed: %v", err)
	}
	if len(assignees) != 2 || len(usernames) != 2 {
		t.Fatalf("expected 2 rows, got %d assignees / %d usernames", len(assignees), len(usernames))
	}
	if assignees[0].Name != "林晨" || assignees[0].Phone != "13800138001" || assignees[0].Label != "弱电工程组" {
		t.Fatalf("unexpected row 0: %+v", assignees[0])
	}
	if usernames[0] != "" {
		t.Fatalf("expected empty username for 3-column template, got %q", usernames[0])
	}
}

func TestParseLegacy4ColMembersXLSX(t *testing.T) {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	sheet := f.GetSheetName(0)
	_ = f.SetSheetRow(sheet, "A1", &[]any{"姓名（必填）", "部门/岗位", "登录账号（选填）", "手机号（选填）"})
	_ = f.SetSheetRow(sheet, "A2", &[]any{"张伟", "一车间", "zhangwei", "13900139001"})
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write xlsx: %v", err)
	}

	assignees, usernames, err := ParseMembersFromXLSX(&buf)
	if err != nil {
		t.Fatalf("ParseMembersFromXLSX legacy failed: %v", err)
	}
	if len(assignees) != 1 {
		t.Fatalf("expected 1 row, got %d", len(assignees))
	}
	if assignees[0].Name != "张伟" || assignees[0].Label != "一车间" || assignees[0].Phone != "13900139001" {
		t.Fatalf("unexpected legacy row: %+v", assignees[0])
	}
	if usernames[0] != "zhangwei" {
		t.Fatalf("expected legacy username zhangwei, got %q", usernames[0])
	}
}
