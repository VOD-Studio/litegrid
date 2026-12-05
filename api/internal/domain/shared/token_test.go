package shared_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"litegrid-api/internal/domain/shared"
)

func TestSanitizeExportSegmentAndUniqueName(t *testing.T) {
	require.Equal(t, "张伟_一车间", shared.SanitizeExportSegment("张伟/一车间: ", 32, "默认"))
	require.Equal(t, "安全隐患", shared.SanitizeExportSegment("..安全隐患..", 32, "默认"))
	require.Equal(t, "默认", shared.SanitizeExportSegment("   .../\\:*?\"<>|  ", 32, "默认"))
	require.Equal(t, "电箱门未", shared.SanitizeExportSegment("电箱门未关闭存在漏电风险", 4, "默认"))

	used := make(map[string]int)
	require.Equal(t, "张伟", shared.UniqueExportName("张伟", used))
	require.Equal(t, "张伟_2", shared.UniqueExportName("张伟", used))
	require.Equal(t, "张伟_3", shared.UniqueExportName("张伟", used))
}

func TestScopeMACVerification(t *testing.T) {
	mac := shared.SignScopeMAC("secret-key", "form-1", "hash-a")
	require.True(t, shared.VerifyScopeMAC("secret-key", "form-1", "hash-a", mac))
	require.False(t, shared.VerifyScopeMAC("secret-key", "form-1", "hash-b", mac))
	require.False(t, shared.VerifyScopeMAC("other-key", "form-1", "hash-a", mac))
}
