package form

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateAlertThresholds(t *testing.T) {
	require.NoError(t, ValidateAlertThresholds(5, 2))
	require.NoError(t, ValidateAlertThresholds(0, 0))
	assert.Error(t, ValidateAlertThresholds(2, 5))
	assert.Error(t, ValidateAlertThresholds(-1, 0))
	assert.Error(t, ValidateAlertThresholds(200, 2))
}

func TestValidateTaskSchedule(t *testing.T) {
	s := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
	eSame := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
	eAfter := time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)
	eBefore := time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC)

	require.NoError(t, ValidateTaskSchedule(&s, &eSame))
	require.NoError(t, ValidateTaskSchedule(&s, &eAfter))
	assert.Error(t, ValidateTaskSchedule(&s, &eBefore))
}

func TestComputeAverageProgress(t *testing.T) {
	assert.Equal(t, 0, ComputeAverageProgress(nil))
	assert.Equal(t, 75, ComputeAverageProgress([]int{50, 100}))
	assert.Equal(t, 56, ComputeAverageProgress([]int{100, 75, 65, 50, 35, 25, 100, 0}))
}

func TestComputeDeadlineAlert(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)

	past := now.AddDate(0, 0, -2)
	al := ComputeDeadlineAlert(&past, 70, IssueStatusPartial, 5, 2, now)
	assert.Equal(t, AlertLevelOverdue, al.Level)
	require.NotNil(t, al.DaysLeft)
	assert.Equal(t, -2, *al.DaysLeft)

	redDue := now.AddDate(0, 0, 2)
	al = ComputeDeadlineAlert(&redDue, 40, IssueStatusPartial, 5, 2, now)
	assert.Equal(t, AlertLevelRed, al.Level)

	yellowDue := now.AddDate(0, 0, 5)
	al = ComputeDeadlineAlert(&yellowDue, 40, IssueStatusPartial, 5, 2, now)
	assert.Equal(t, AlertLevelYellow, al.Level)

	normalDue := now.AddDate(0, 0, 8)
	al = ComputeDeadlineAlert(&normalDue, 40, IssueStatusPartial, 5, 2, now)
	assert.Equal(t, AlertLevelNormal, al.Level)

	done := ComputeDeadlineAlert(&past, 100, IssueStatusRectified, 5, 2, now)
	assert.Equal(t, AlertLevelCompleted, done.Level)

	rejected := ComputeDeadlineAlert(&past, 100, IssueStatusRejected, 5, 2, now)
	assert.Equal(t, AlertLevelOverdue, rejected.Level)
}
